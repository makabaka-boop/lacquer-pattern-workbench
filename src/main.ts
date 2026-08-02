import './styles.css'
import type {
  PatternScheme,
  FilterOptions,
  StepNote,
  SchemeStatus,
  RiskLevel,
  ColorInfo,
  WorkbenchView,
  WorkbenchTab,
  SchemeReadiness,
  ReviewRecord,
  FieldChange,
  AdjustmentReason,
  AdjustmentProgress,
  FinalizedSummary,
  ReviewConclusion,
  ChangeField,
  ExecutionOrder,
  ExecutionStatus,
  TestResult,
  ExecutionFilterOptions,
  TestRecord,
  ImportValidationResult,
  ImportIssue
} from './types'
import {
  CHANGE_FIELD_LABELS
} from './types'
import {
  BOX_TYPES,
  COLORS,
  LINE_METHODS,
  STATUSES,
  RISK_LEVELS,
  STATUS_COLOR_MAP,
  RISK_COLOR_MAP,
  EXECUTION_STATUSES,
  EXECUTION_STATUS_COLOR_MAP,
  TEST_RESULTS,
  TEST_RESULT_COLOR_MAP,
  MAX_ACTIVITY_DURATION
} from './constants'
import { loadSchemes, saveSchemes, generateId, exportToJson, importFromJson, loadExecutionOrders, saveExecutionOrders } from './utils/storage'
import {
  checkAllSchemes,
  checkSingleScheme,
  getSchemeReadiness,
  isPriorityScheme,
  sortSchemesByPriority
} from './utils/checker'
import { filterSchemes, sortSchemes } from './utils/filter'
import { generateMaterialSummary } from './utils/material'
import { createSampleSchemes, createSampleExecutionOrders } from './utils/sampleData'

type AppView = 'manager' | 'workbench'

const REVIEW_CONCLUSION_COLORS: Record<ReviewConclusion, string> = {
  '通过': '#00A86B',
  '需调整': '#C82506',
  '待定': '#FFB61E',
  '驳回': '#7B5EA7'
}

class App {
  private schemes: PatternScheme[] = []
  private selectedId: string | null = null
  private selectedIds: Set<string> = new Set()
  private filters: FilterOptions = {
    boxType: '',
    mainColor: '',
    status: '',
    minDuration: null,
    maxDuration: null,
    riskLevel: ''
  }
  private showChecks = true
  private showFinalizedModal = false
  private batchMode = false

  private showImportModal = false
  private pendingImportResult: ImportValidationResult | null = null
  private importMergeMode: boolean = true

  private batchForceFinalizeDetails: Map<string, string[]> | null = null

  private currentView: AppView = 'workbench'
  private workbenchTab: WorkbenchTab = 'list'
  private workbenchView: WorkbenchView = 'all'
  private workbenchSelectedId: string | null = null
  private workbenchFilters: FilterOptions = {
    boxType: '',
    mainColor: '',
    status: '',
    minDuration: null,
    maxDuration: null,
    riskLevel: ''
  }

  private summaryTabManager: Record<string, 'manager' | 'workbench'> = {}

  private executionOrders: ExecutionOrder[] = []
  private selectedExecutionId: string | null = null
  private executionFilters: ExecutionFilterOptions = {
    boxType: '',
    riskLevel: '',
    status: '',
    executor: ''
  }
  private executionQuadrant: 'all' | ExecutionStatus = 'all'

  private appElement: HTMLElement

  constructor() {
    this.appElement = document.getElementById('app')!
    this.init()
  }

  private init(): void {
    const stored = loadSchemes()
    if (stored.length > 0) {
      this.schemes = stored.map(s => ({
        ...s,
        reviewRecords: s.reviewRecords || [],
        fieldChanges: s.fieldChanges || [],
        adjustmentReasons: s.adjustmentReasons || [],
        adjustmentProgress: s.adjustmentProgress || [],
        finalizedSummary: s.finalizedSummary || null
      }))
    } else {
      this.schemes = createSampleSchemes()
      this.save()
    }

    const validSchemeIds = new Set(this.schemes.map(s => s.id))
    const storedOrders = loadExecutionOrders(validSchemeIds)
    if (storedOrders.length > 0) {
      this.executionOrders = storedOrders
    } else {
      this.executionOrders = createSampleExecutionOrders(this.schemes)
      this.saveExecution()
    }

    if (this.schemes.length > 0) {
      this.selectedId = this.schemes[0].id
      this.workbenchSelectedId = this.schemes[0].id
    }

    if (this.executionOrders.length > 0) {
      this.selectedExecutionId = this.executionOrders[0].id
    }

    this.render()
  }

  private save(): void {
    saveSchemes(this.schemes)
  }

  private saveExecution(): void {
    saveExecutionOrders(this.executionOrders)
  }

  private applyImport(merge: boolean): void {
    if (!this.pendingImportResult) return

    const imported = this.pendingImportResult.schemes

    if (merge) {
      this.schemes = [...this.schemes, ...imported]
    } else {
      this.schemes = imported
    }

    this.save()

    if (this.schemes.length > 0) {
      this.selectedId = this.schemes[0].id
      this.workbenchSelectedId = this.schemes[0].id
    } else {
      this.selectedId = null
      this.workbenchSelectedId = null
    }

    const errorSchemes = imported.filter(s => s.importIssues?.some(i => i.severity === 'error'))
    if (errorSchemes.length > 0) {
      console.warn(`导入完成：${errorSchemes.length} 个方案存在错误，请在复核台查看`, errorSchemes)
    }

    this.showImportModal = false
    this.pendingImportResult = null
    this.render()
  }

  private getSelectedExecution(): ExecutionOrder | undefined {
    return this.executionOrders.find(e => e.id === this.selectedExecutionId)
  }

  private detectMissingInfo(scheme: PatternScheme): string[] {
    const missing: string[] = []
    if (scheme.coatingCount === null || scheme.coatingCount <= 0) missing.push('罩面次数未填写或无效')
    if (!scheme.targetAudience.trim()) missing.push('适合人群未填写')
    if (!scheme.operationReminder.trim()) missing.push('操作提醒未填写')
    if (!scheme.colorDescription.trim()) missing.push('配色说明未填写')
    if (scheme.stepNotes.some(s => !s.title.trim() || !s.note.trim())) missing.push('存在步骤信息不完整')
    if (scheme.status === '已定稿' && !scheme.finalizedSummary) missing.push('已定稿但缺少定稿摘要')
    return missing
  }

  private syncExecutionOrdersWithScheme(schemeId: string): void {
    const scheme = this.schemes.find(s => s.id === schemeId)
    if (!scheme) return

    let hasUpdates = false
    this.executionOrders = this.executionOrders.map(order => {
      if (order.schemeId !== schemeId) return order
      if (order.archived) return order
      if (order.status === '已完成') return order

      const updatedFields: Partial<ExecutionOrder> = {}
      let needsSync = false

      if (order.schemeName !== scheme.name) {
        updatedFields.schemeName = scheme.name
        needsSync = true
      }
      if (order.boxType !== scheme.boxType) {
        updatedFields.boxType = scheme.boxType
        needsSync = true
      }
      if (JSON.stringify(order.mainColor) !== JSON.stringify(scheme.mainColor)) {
        updatedFields.mainColor = { ...scheme.mainColor }
        needsSync = true
      }
      if (JSON.stringify(order.secondaryColor) !== JSON.stringify(scheme.secondaryColor)) {
        updatedFields.secondaryColor = { ...scheme.secondaryColor }
        needsSync = true
      }
      if (order.lineMethod !== scheme.lineMethod) {
        updatedFields.lineMethod = scheme.lineMethod
        needsSync = true
      }
      if (order.coatingCount !== scheme.coatingCount) {
        updatedFields.coatingCount = scheme.coatingCount
        needsSync = true
      }
      if (order.durationHours !== scheme.durationHours) {
        updatedFields.durationHours = scheme.durationHours
        needsSync = true
      }
      if (order.targetAudience !== scheme.targetAudience) {
        updatedFields.targetAudience = scheme.targetAudience
        needsSync = true
      }
      if (order.operationReminder !== scheme.operationReminder) {
        updatedFields.operationReminder = scheme.operationReminder
        needsSync = true
      }
      if (order.colorDescription !== scheme.colorDescription) {
        updatedFields.colorDescription = scheme.colorDescription
        needsSync = true
      }
      if (order.riskLevel !== scheme.riskLevel) {
        updatedFields.riskLevel = scheme.riskLevel
        needsSync = true
      }
      if (JSON.stringify(order.stepNotes) !== JSON.stringify(scheme.stepNotes)) {
        updatedFields.stepNotes = this.normalizeStepNotes(scheme.stepNotes.map(s => ({ ...s })))
        needsSync = true
      }

      const freshMissingInfo = this.detectMissingInfo(scheme)
      if (JSON.stringify(order.missingInfo) !== JSON.stringify(freshMissingInfo)) {
        updatedFields.missingInfo = freshMissingInfo
        needsSync = true
      }

      if (needsSync) {
        hasUpdates = true
        return {
          ...order,
          ...updatedFields,
          updatedAt: Date.now()
        }
      }
      return order
    })

    if (hasUpdates) {
      this.saveExecution()
    }
  }

  private propagateAdjustmentReasonToOrders(schemeId: string, reason: AdjustmentReason): void {
    let hasUpdates = false
    this.executionOrders = this.executionOrders.map(order => {
      if (order.schemeId !== schemeId || order.archived || order.status === '已完成') return order
      const alreadyExists = order.adjustmentReasons.some(r => r.id === reason.id)
      if (alreadyExists) return order
      hasUpdates = true
      return {
        ...order,
        adjustmentReasons: [...order.adjustmentReasons, reason],
        updatedAt: Date.now()
      }
    })
    if (hasUpdates) this.saveExecution()
  }

  private propagateAdjustmentProgressToOrders(schemeId: string, progress: AdjustmentProgress): void {
    let hasUpdates = false
    this.executionOrders = this.executionOrders.map(order => {
      if (order.schemeId !== schemeId || order.archived || order.status === '已完成') return order
      const alreadyExists = order.adjustmentProgress.some(p => p.id === progress.id)
      if (alreadyExists) return order
      hasUpdates = true
      return {
        ...order,
        adjustmentProgress: [...order.adjustmentProgress, progress],
        updatedAt: Date.now()
      }
    })
    if (hasUpdates) this.saveExecution()
  }

  private createExecutionOrderFromScheme(schemeId: string): ExecutionOrder | null {
    const scheme = this.schemes.find(s => s.id === schemeId)
    if (!scheme) return null

    if (scheme.status !== '待试配' && scheme.status !== '需调整') {
      alert('只有「待试配」或「需调整」状态的方案才能生成试制任务')
      return null
    }

    const activeOrder = this.executionOrders.find(e =>
      e.schemeId === schemeId && !e.archived &&
      (e.status === '待执行' || e.status === '执行中' || e.status === '需返工')
    )
    if (activeOrder) {
      alert('该方案已有未完成的试制任务，请先完成或关闭现有任务')
      return null
    }

    const existingCompleted = this.executionOrders.filter(e => e.schemeId === schemeId && !e.archived)
    if (existingCompleted.length > 0) {
      const roundInfo = existingCompleted.length > 0
        ? `\n\n该方案已有 ${existingCompleted.length} 轮试制记录。创建新任务后，旧记录将归档保存但不再显示在默认列表中。`
        : ''
      if (!confirm(`将为方案「${scheme.name}」创建新一轮试制任务。${roundInfo}\n\n是否继续？`)) {
        return null
      }

      const archiveTime = Date.now()
      this.executionOrders = this.executionOrders.map(e => {
        if (e.schemeId === schemeId && !e.archived) {
          return { ...e, archived: true, archivedAt: archiveTime }
        }
        return e
      })
    }

    const criticalErrors = scheme.importIssues?.filter(i => i.severity === 'error' && i.action === 'flagged') ?? []
    if (criticalErrors.length > 0) {
      const errorMsg = criticalErrors.map(e => `• ${e.message}`).join('\n')
      if (!confirm(`该方案存在 ${criticalErrors.length} 个未解决的导入错误：\n\n${errorMsg}\n\n仍要生成试制任务吗？任务的 missingInfo 将记录生成时的缺失字段。`)) {
        return null
      }
    }

    const missingInfo = this.detectMissingInfo(scheme)
    const maxRound = existingCompleted.length > 0
      ? Math.max(...existingCompleted.map(e => e.round || 1))
      : 0
    const newRound = maxRound + 1

    const order: ExecutionOrder = {
      id: generateId(),
      schemeId: scheme.id,
      schemeName: scheme.name,
      status: '待执行',
      boxType: scheme.boxType,
      mainColor: { ...scheme.mainColor },
      secondaryColor: { ...scheme.secondaryColor },
      lineMethod: scheme.lineMethod,
      coatingCount: scheme.coatingCount,
      durationHours: scheme.durationHours,
      targetAudience: scheme.targetAudience,
      operationReminder: scheme.operationReminder,
      stepNotes: scheme.stepNotes.map(s => ({ ...s })),
      riskLevel: scheme.riskLevel,
      colorDescription: scheme.colorDescription,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      startedAt: null,
      completedAt: null,
      testRecords: [],
      missingInfo,
      adjustmentReasons: [],
      adjustmentProgress: [],
      currentExecutor: null,
      totalActualHours: 0,
      archived: false,
      archivedAt: null,
      round: newRound
    }

    this.executionOrders.unshift(order)
    this.selectedExecutionId = order.id
    this.saveExecution()
    this.render()
    return order
  }

  private startExecution(orderId: string, executor: string): boolean {
    const index = this.executionOrders.findIndex(e => e.id === orderId)
    if (index === -1) return false

    const order = this.executionOrders[index]
    if (order.status !== '待执行' && order.status !== '需返工') {
      alert('只有「待执行」或「需返工」状态的试制任务可以开始执行')
      return false
    }

    if (!executor.trim()) {
      alert('请输入执行人姓名')
      return false
    }

    const scheme = this.schemes.find(s => s.id === order.schemeId)
    const freshMissingInfo = scheme ? this.detectMissingInfo(scheme) : order.missingInfo

    this.executionOrders[index] = {
      ...order,
      status: '执行中',
      startedAt: order.startedAt || Date.now(),
      currentExecutor: executor.trim(),
      missingInfo: freshMissingInfo,
      updatedAt: Date.now()
    }

    if (scheme) {
      this.syncExecutionOrdersWithScheme(order.schemeId)
    }

    this.saveExecution()
    this.render()
    return true
  }

  private recordTestResult(orderId: string, result: TestResult, executor: string, actualHours: number | null, issues: string, suggestions: string): boolean {
    const index = this.executionOrders.findIndex(e => e.id === orderId)
    if (index === -1) return false

    const order = this.executionOrders[index]
    if (order.status !== '执行中') {
      alert('只有「执行中」状态的试制任务可以记录试配结果')
      return false
    }

    const executorName = executor.trim() || '未填写'
    const now = Date.now()

    let newStatus: ExecutionStatus = order.status
    if (result === '通过') {
      newStatus = '已完成'
    } else if (result === '需调整') {
      newStatus = '需返工'
    }

    const record: TestRecord = {
      id: generateId(),
      timestamp: now,
      result,
      executor: executorName,
      actualHours,
      issues,
      suggestions,
      statusBefore: order.status,
      statusAfter: newStatus
    }

    const updatedOrder: ExecutionOrder = {
      ...order,
      status: newStatus,
      completedAt: newStatus === '已完成' ? now : order.completedAt,
      currentExecutor: newStatus === '已完成' ? null : order.currentExecutor,
      testRecords: [...order.testRecords, record],
      totalActualHours: order.totalActualHours + (actualHours || 0),
      updatedAt: now
    }

    const schemeIndex = this.schemes.findIndex(s => s.id === order.schemeId)
    const scheme = schemeIndex !== -1 ? this.schemes[schemeIndex] : null

    if (result === '需调整') {
      const reasonContent = suggestions.trim()
        || (issues.trim() ? `试配发现问题：${issues.trim()}` : '试配结果为需调整，请根据建议进行改进')

      const sharedReason: AdjustmentReason = {
        id: generateId(),
        createdAt: now,
        content: reasonContent
      }

      updatedOrder.adjustmentReasons = [...updatedOrder.adjustmentReasons, sharedReason]

      if (scheme) {
        const wasAlreadyAdjustment = scheme.status === '需调整'
        const reviewRecord: ReviewRecord = {
          id: generateId(),
          timestamp: now,
          conclusion: '需调整',
          reviewer: executorName,
          comment: `第${order.round || 1}轮试配需调整。${issues.trim() ? `问题：${issues.trim()}` : ''}${suggestions.trim() ? `建议：${suggestions.trim()}` : ''}（任务ID: ${order.id}，记录ID: ${record.id}）`,
          statusBefore: scheme.status,
          statusAfter: '需调整'
        }

        const statusFieldChange = wasAlreadyAdjustment ? null : this.generateFieldChange(
          scheme.id, 'status', scheme.status, '需调整', executorName,
          `第${order.round || 1}轮试配结果为需调整（任务ID: ${order.id}，记录ID: ${record.id}）。${reasonContent}`
        )

        this.schemes[schemeIndex] = {
          ...scheme,
          status: '需调整',
          adjustmentReasons: [...scheme.adjustmentReasons, sharedReason],
          reviewRecords: [...scheme.reviewRecords, reviewRecord],
          fieldChanges: statusFieldChange
            ? [...scheme.fieldChanges, statusFieldChange]
            : scheme.fieldChanges,
          importIssues: undefined,
          updatedAt: now
        }
      }
    } else if (result === '通过') {
      if (scheme) {
        const readiness = getSchemeReadiness(scheme)
        if (readiness.isReadyForFinal) {
          const summary = this.autoGenerateSummary(scheme)
          const reviewRecord: ReviewRecord = {
            id: generateId(),
            timestamp: now,
            conclusion: '通过',
            reviewer: executorName,
            comment: `第${order.round || 1}轮试配通过，执行人：${executorName}，实际耗时：${actualHours !== null ? actualHours + ' 小时' : '未记录'}。${issues.trim() ? `试配备注：${issues.trim()}` : ''}（任务ID: ${order.id}）`,
            statusBefore: scheme.status,
            statusAfter: '已定稿'
          }
          const statusFieldChange = this.generateFieldChange(
            scheme.id, 'status', scheme.status, '已定稿', executorName,
            `第${order.round || 1}轮试配通过（任务ID: ${order.id}，记录ID: ${record.id}）`
          )
          this.schemes[schemeIndex] = {
            ...scheme,
            status: '已定稿',
            finalizedSummary: summary,
            reviewRecords: [...scheme.reviewRecords, reviewRecord],
            fieldChanges: [...scheme.fieldChanges, statusFieldChange],
            importIssues: undefined,
            updatedAt: now
          }
        } else {
          const blockingList = [
            ...readiness.blockingReasons,
            readiness.hasMissingInfo ? '存在缺失的必填信息' : null,
            readiness.hasDurationOverflow ? `预计时长 ${scheme.durationHours}h 超出建议上限` : null,
            readiness.hasColorConflict ? '主辅色对比度较低' : null
          ].filter(Boolean)

          const reviewRecord: ReviewRecord = {
            id: generateId(),
            timestamp: now,
            conclusion: '待定',
            reviewer: executorName,
            comment: `第${order.round || 1}轮试配通过，但方案尚不满足定稿条件：${blockingList.join('；')}。执行人：${executorName}，实际耗时：${actualHours !== null ? actualHours + ' 小时' : '未记录'}。请补全方案信息后再行定稿。（任务ID: ${order.id}）`,
            statusBefore: scheme.status,
            statusAfter: scheme.status
          }
          this.schemes[schemeIndex] = {
            ...scheme,
            reviewRecords: [...scheme.reviewRecords, reviewRecord],
            importIssues: undefined,
            updatedAt: now
          }
        }
      }
    } else if (result === '待定') {
      if (scheme) {
        const reviewRecord: ReviewRecord = {
          id: generateId(),
          timestamp: now,
          conclusion: '待定',
          reviewer: executorName,
          comment: `第${order.round || 1}轮试配结果待定。${issues.trim() ? `备注：${issues.trim()}` : ''}${suggestions.trim() ? `后续建议：${suggestions.trim()}` : ''}（任务ID: ${order.id}，记录ID: ${record.id}）`,
          statusBefore: scheme.status,
          statusAfter: scheme.status
        }
        this.schemes[schemeIndex] = {
          ...scheme,
          reviewRecords: [...scheme.reviewRecords, reviewRecord],
          updatedAt: now
        }
      }
    }

    this.executionOrders[index] = updatedOrder

    if (scheme) {
      this.save()
    }
    this.saveExecution()
    this.render()
    return true
  }

  private addExecutionProgress(orderId: string, content: string, operator: string): boolean {
    const index = this.executionOrders.findIndex(e => e.id === orderId)
    if (index === -1) return false
    if (!content.trim() || !operator.trim()) {
      alert('请填写完整的进展信息')
      return false
    }

    const progress: AdjustmentProgress = {
      id: generateId(),
      timestamp: Date.now(),
      content: content.trim(),
      operator: operator.trim()
    }

    this.executionOrders[index] = {
      ...this.executionOrders[index],
      adjustmentProgress: [...this.executionOrders[index].adjustmentProgress, progress],
      updatedAt: Date.now()
    }

    const schemeId = this.executionOrders[index].schemeId
    const schemeIndex = this.schemes.findIndex(s => s.id === schemeId)
    if (schemeIndex !== -1) {
      this.schemes[schemeIndex] = {
        ...this.schemes[schemeIndex],
        adjustmentProgress: [...this.schemes[schemeIndex].adjustmentProgress, progress],
        updatedAt: Date.now()
      }
      this.save()
    }

    this.propagateAdjustmentProgressToOrders(schemeId, progress)
    this.saveExecution()
    this.render()
    return true
  }

  private getFilteredExecutionOrders(): ExecutionOrder[] {
    const executorQuery = this.executionFilters.executor.trim().toLowerCase()
    let result = this.executionOrders.filter(order => {
      if (order.archived && !this.executionFilters.showArchived) return false
      if (this.executionQuadrant !== 'all' && order.status !== this.executionQuadrant) return false
      if (this.executionFilters.boxType && order.boxType !== this.executionFilters.boxType) return false
      if (this.executionFilters.riskLevel && order.riskLevel !== this.executionFilters.riskLevel) return false
      if (this.executionFilters.status && order.status !== this.executionFilters.status) return false
      if (executorQuery) {
        const matchesCurrent = order.currentExecutor?.toLowerCase().includes(executorQuery)
        const matchesRecords = order.testRecords.some(r =>
          r.executor && r.executor.toLowerCase().includes(executorQuery)
        )
        const matchesProgress = order.adjustmentProgress.some(p =>
          p.operator && p.operator.toLowerCase().includes(executorQuery)
        )
        if (!matchesCurrent && !matchesRecords && !matchesProgress) return false
      }
      return true
    })

    result = [...result].sort((a, b) => {
      if (a.archived !== b.archived) return a.archived ? 1 : -1
      const statusOrder: Record<ExecutionStatus, number> = { '执行中': 0, '待执行': 1, '需返工': 2, '已完成': 3 }
      if (statusOrder[a.status] !== statusOrder[b.status]) return statusOrder[a.status] - statusOrder[b.status]
      return b.updatedAt - a.updatedAt
    })

    return result
  }

  private getSelectedScheme(): PatternScheme | undefined {
    return this.schemes.find(s => s.id === this.selectedId)
  }

  private getWorkbenchSelectedScheme(): PatternScheme | undefined {
    return this.schemes.find(s => s.id === this.workbenchSelectedId)
  }

  private getFilteredSchemes(): PatternScheme[] {
    let result = filterSchemes(this.schemes, this.filters)
    result = sortSchemes(result, 'updatedAt', false)
    return result
  }

  private getWorkbenchFilteredSchemes(): PatternScheme[] {
    let result = filterSchemes(this.schemes, this.workbenchFilters)
    if (this.workbenchView === 'priority') {
      result = result.filter(s => isPriorityScheme(s))
      result = sortSchemesByPriority(result)
    } else {
      result = sortSchemesByPriority(result)
    }
    return result
  }

  private formatTimestamp(timestamp: number): string {
    const date = new Date(timestamp)
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    const hh = String(date.getHours()).padStart(2, '0')
    const mm = String(date.getMinutes()).padStart(2, '0')
    return `${y}-${m}-${d} ${hh}:${mm}`
  }

  private serializeFieldValue(field: ChangeField, scheme: PatternScheme): string {
    const value = (scheme as any)[field]
    return this.serializeValue(field, value)
  }

  private serializeValue(field: ChangeField, value: any): string {
    if (value === null || value === undefined) return '（未设置）'
    switch (field) {
      case 'mainColor':
      case 'secondaryColor':
        return value ? `${value.name}(${value.hex})` : '（未设置）'
      case 'coatingCount':
        return value !== null ? `${value} 次` : '（未设置）'
      case 'durationHours':
        return `${value} 小时`
      case 'riskLevel':
        return `${value}风险`
      case 'stepNotes':
        if (Array.isArray(value) && value.length > 0) {
          return `共 ${value.length} 步`
        }
        return '（无步骤）'
      default:
        if (typeof value === 'string') {
          return value || '（未填写）'
        }
        return String(value)
    }
  }

  private generateFieldChange(id: string, field: ChangeField, before: any, after: any, operator: string, reason?: string): FieldChange {
    return {
      id: generateId(),
      timestamp: Date.now(),
      field,
      fieldLabel: CHANGE_FIELD_LABELS[field],
      beforeValue: this.serializeValue(field, before),
      afterValue: this.serializeValue(field, after),
      operator,
      reason
    }
  }

  private normalizeStepNotes(steps: StepNote[]): StepNote[] {
    return steps.map((s, i) => ({
      step: i + 1,
      title: s.title,
      note: s.note
    }))
  }

  private describeStepDiff(before: StepNote[], after: StepNote[]): { beforeSummary: string; afterSummary: string; reason: string } {
    const beforeCount = before.length
    const afterCount = after.length
    const changes: string[] = []

    if (afterCount > beforeCount) {
      changes.push(`新增第${afterCount}步「${after[afterCount - 1].title || '未命名'}」`)
    } else if (afterCount < beforeCount) {
      const removed = before.slice(afterCount)
      removed.forEach(r => changes.push(`删除步骤「${r.title || '未命名'}」`))
    }

    const minLen = Math.min(beforeCount, afterCount)
    for (let i = 0; i < minLen; i++) {
      const b = before[i]
      const a = after[i]
      if (b.title !== a.title || b.note !== a.note) {
        const parts: string[] = []
        if (b.title !== a.title) parts.push(`标题「${b.title || '空'}」→「${a.title || '空'}」`)
        if (b.note !== a.note) parts.push('备注已修改')
        changes.push(`第${i + 1}步：${parts.join('，')}`)
      }
    }

    const beforeSummary = before.length > 0
      ? before.map(s => `${s.step}.${s.title || '未命名'}`).join(' → ')
      : '（无步骤）'
    const afterSummary = after.length > 0
      ? after.map(s => `${s.step}.${s.title || '未命名'}`).join(' → ')
      : '（无步骤）'

    return {
      beforeSummary: before.length > 0 ? `共${before.length}步：${beforeSummary}` : '（无步骤）',
      afterSummary: after.length > 0 ? `共${after.length}步：${afterSummary}` : '（无步骤）',
      reason: changes.length > 0 ? changes.join('；') : '步骤顺序调整'
    }
  }

  private autoGenerateSummary(scheme: PatternScheme): FinalizedSummary {
    const highlights: string[] = []
    highlights.push(`盒型采用「${scheme.boxType}」，工艺类型明确`)
    highlights.push(`主色「${scheme.mainColor.name}」搭配辅色「${scheme.secondaryColor.name}」，视觉层次清晰`)
    highlights.push(`描线方式：${scheme.lineMethod}，工艺细节明确`)
    if (scheme.coatingCount !== null) highlights.push(`罩面次数：${scheme.coatingCount} 次`)
    highlights.push(`预计工时：${scheme.durationHours} 小时`)
    highlights.push(`适合人群：${scheme.targetAudience || '通用'}`)

    const keyPoints: string[] = []
    keyPoints.push(`确认盒型：${scheme.boxType}`)
    keyPoints.push(`主色 ${scheme.mainColor.name} (${scheme.mainColor.hex})`)
    keyPoints.push(`辅色 ${scheme.secondaryColor.name} (${scheme.secondaryColor.hex})`)
    keyPoints.push(`描线：${scheme.lineMethod}`)
    if (scheme.coatingCount !== null) keyPoints.push(`罩面：${scheme.coatingCount} 次`)
    keyPoints.push(`总工时：${scheme.durationHours} 小时`)
    keyPoints.push(`步骤数：${scheme.stepNotes.length} 步`)

    const decisionBasis = `经过漆艺工艺复核，本方案在盒型选型、主辅色搭配和髹饰流程上具备可试制性，可作为非遗体验或工坊小批量制作的定稿依据。`

    let riskAssessment = ''
    if (scheme.riskLevel === '高') {
      riskAssessment = '本方案工艺复杂度较高，对制作人员技术要求高，需安排经验丰富的漆艺师全程把控质量，严格按照髹饰要求执行。'
    } else if (scheme.riskLevel === '中') {
      riskAssessment = '本方案存在一定工艺难度，需按漆艺流程操作，重点关注配色准确性、描线稳定性和罩面细节。'
    } else {
      riskAssessment = '本方案工艺难度较低，适合常规漆艺体验或基础试制流程，风险可控。'
    }

    const executionStandard = `按漆艺试制流程执行，确保每一步工艺参数准确，注意配色均匀性、描线边界和罩面厚薄，保证成品质量一致。`

    const qualityRequirements = `严格遵循工艺规范，确保配色准确、线条流畅、罩面均匀，成品达到${scheme.riskLevel}风险等级对应质量标准。`

    return {
      generatedAt: Date.now(),
      managerView: {
        decisionBasis,
        riskAssessment,
        keyHighlights: highlights
      },
      workbenchView: {
        executionStandard,
        keyPoints,
        qualityRequirements
      }
    }
  }

  private tryUpdateStatus(id: string, newStatus: SchemeStatus): boolean {
    const scheme = this.schemes.find(s => s.id === id)
    if (!scheme) return false

    if (newStatus === '需调整' && scheme.status !== '需调整') {
      const reason = prompt('请输入调整原因：', '')
      if (reason === null) return false
      if (!reason.trim()) {
        alert('请输入调整原因')
        return false
      }

      const newReason: AdjustmentReason = {
        id: generateId(),
        createdAt: Date.now(),
        content: reason.trim()
      }

      const fieldChanges = [...scheme.fieldChanges]
      fieldChanges.push(this.generateFieldChange(id, 'status', scheme.status, newStatus, '系统', reason.trim()))

      const newAdjustmentReasons = [...scheme.adjustmentReasons, newReason]

      const index = this.schemes.findIndex(s => s.id === id)
      if (index !== -1) {
        this.schemes[index] = {
          ...this.schemes[index],
          status: newStatus,
          adjustmentReasons: newAdjustmentReasons,
          fieldChanges,
          importIssues: undefined,
          updatedAt: Date.now()
        }
        this.save()
        this.syncExecutionOrdersWithScheme(id)
        this.propagateAdjustmentReasonToOrders(id, newReason)
        this.render()
      }
      return true
    }

    if (newStatus === '已定稿' && scheme.status !== '已定稿') {
      const readiness = getSchemeReadiness(scheme)
      let forceReason = ''
      if (!readiness.isReadyForFinal) {
        const issues: string[] = []
        if (readiness.blockingReasons.length > 0) issues.push(...readiness.blockingReasons)
        if (readiness.hasMissingInfo) issues.push('存在缺失的必填信息')
        if (readiness.hasDurationOverflow) issues.push(`预计时长 ${scheme.durationHours}h 超出建议上限`)
        if (readiness.hasColorConflict) issues.push('主辅色对比度较低，可能影响视觉层次')

        const confirmMsg = `该方案暂不满足定稿条件，存在以下问题：\n\n${issues.map((i, idx) => `${idx + 1}. ${i}`).join('\n')}\n\n是否仍要强制标记为「已定稿」？`

        if (!confirm(confirmMsg)) {
          return false
        }
        forceReason = `强制定稿，存在未解决问题：${issues.join('；')}`
      }

      const summary = this.autoGenerateSummary(scheme)
      const activeOrders = this.executionOrders.filter(e => e.schemeId === id && !e.archived)
      const completedOrders = activeOrders.filter(e => e.status === '已完成')
      const executionNote = completedOrders.length > 0
        ? `已完成${completedOrders.length}轮试制，最近执行人：${completedOrders[0].testRecords[completedOrders[0].testRecords.length - 1]?.executor || '未知'}。`
        : '无试制完成记录。'

      const reviewRecord: ReviewRecord = {
        id: generateId(),
        timestamp: Date.now(),
        conclusion: '通过',
        reviewer: '系统自动',
        comment: `${forceReason ? `【强制定稿】${forceReason}。` : '方案已通过评审，自动标记为已定稿状态。'}${executionNote}`,
        statusBefore: scheme.status,
        statusAfter: '已定稿'
      }

      const fieldChanges = [...scheme.fieldChanges]
      const statusChange = this.generateFieldChange(
        id, 'status', scheme.status, newStatus, '系统',
        forceReason || `${executionNote}定稿摘要已自动生成`
      )
      fieldChanges.push(statusChange)

      const index = this.schemes.findIndex(s => s.id === id)
      if (index !== -1) {
        this.schemes[index] = {
          ...this.schemes[index],
          status: newStatus,
          finalizedSummary: summary,
          reviewRecords: [...scheme.reviewRecords, reviewRecord],
          fieldChanges,
          importIssues: undefined,
          updatedAt: Date.now()
        }
        this.save()
        this.syncExecutionOrdersWithScheme(id)
        this.render()
      }
      return true
    }

    this.updateScheme(id, { status: newStatus })
    return true
  }

  private updateScheme(id: string, updates: Partial<PatternScheme>): void {
    const index = this.schemes.findIndex(s => s.id === id)
    if (index !== -1) {
      const original = { ...this.schemes[index] }
      const newFieldChanges: FieldChange[] = []

      if (updates.stepNotes) {
        updates.stepNotes = this.normalizeStepNotes(updates.stepNotes)
      }

      Object.keys(updates).forEach(key => {
        const field = key as ChangeField
        if (key === 'updatedAt') return
        const before = (original as any)[key]
        const after = (updates as any)[key]

        let isChanged = false
        if (key === 'mainColor' || key === 'secondaryColor') {
          if (before && after && (before.name !== after.name || before.hex !== after.hex)) {
            isChanged = true
          }
        } else if (key === 'stepNotes') {
          if (JSON.stringify(before) !== JSON.stringify(after)) {
            isChanged = true
          }
        } else {
          if (before !== after) {
            isChanged = true
          }
        }

        if (isChanged && CHANGE_FIELD_LABELS[field]) {
          if (field === 'stepNotes') {
            const diff = this.describeStepDiff(before as StepNote[], after as StepNote[])
            newFieldChanges.push({
              id: generateId(),
              timestamp: Date.now(),
              field,
              fieldLabel: CHANGE_FIELD_LABELS[field],
              beforeValue: diff.beforeSummary,
              afterValue: diff.afterSummary,
              operator: '用户修改',
              reason: diff.reason
            })
          } else {
            newFieldChanges.push(this.generateFieldChange(id, field, before, after, '用户修改'))
          }
        }
      })

      this.schemes[index] = {
        ...this.schemes[index],
        ...updates,
        fieldChanges: [...this.schemes[index].fieldChanges, ...newFieldChanges],
        importIssues: undefined,
        updatedAt: Date.now()
      }
      this.save()
      this.syncExecutionOrdersWithScheme(id)
      this.render()
    }
  }

  private addScheme(scheme: PatternScheme): void {
    this.schemes.unshift(scheme)
    this.selectedId = scheme.id
    this.workbenchSelectedId = scheme.id
    this.save()
    this.render()
  }

  private duplicateScheme(id: string): void {
    const original = this.schemes.find(s => s.id === id)
    if (!original) return

    const activeOrders = this.executionOrders.filter(
      e => e.schemeId === id && !e.archived && e.status !== '已完成'
    )
    if (activeOrders.length > 0) {
      const orderStatus = activeOrders.map(o => o.status).join('、')
      if (!confirm(
        `原方案「${original.name}」有 ${activeOrders.length} 个未完成的试制任务（状态：${orderStatus}）。\n\n` +
        `副本将继承相同的工艺步骤和颜色配置，但不会关联原方案的试制记录。\n` +
        `执行人员可能因两个方案外观相似而混淆。建议先完成原方案的试制任务，或修改副本的关键参数后再创建任务。\n\n` +
        `是否仍要创建副本？`
      )) return
    }

    const now = Date.now()
    const newId = generateId()
    const duplicationNote: FieldChange = {
      id: generateId(),
      timestamp: now,
      field: 'name',
      fieldLabel: CHANGE_FIELD_LABELS.name,
      beforeValue: original.name,
      afterValue: original.name + ' 副本',
      operator: '用户复制',
      reason: `从方案「${original.name}」（ID: ${original.id}）复制创建，继承工艺步骤和颜色配置`
    }

    const newScheme: PatternScheme = {
      ...original,
      id: newId,
      name: original.name + ' 副本',
      status: '待试配',
      createdAt: now,
      updatedAt: now,
      stepNotes: original.stepNotes.map(s => ({ ...s })),
      mainColor: { ...original.mainColor },
      secondaryColor: { ...original.secondaryColor },
      reviewRecords: [],
      fieldChanges: [duplicationNote],
      adjustmentReasons: [],
      adjustmentProgress: [],
      finalizedSummary: null,
      importIssues: undefined,
      schemaVersion: original.schemaVersion
    }
    this.addScheme(newScheme)
  }

  private deleteScheme(id: string): void {
    const activeOrders = this.executionOrders.filter(e => e.schemeId === id && !e.archived && e.status !== '已完成')
    if (activeOrders.length > 0) {
      if (!confirm(`该方案有 ${activeOrders.length} 个进行中的试制任务，删除方案将同时归档这些任务。确定继续吗？`)) return
    } else {
      if (!confirm('确定要删除这个方案吗？')) return
    }

    this.schemes = this.schemes.filter(s => s.id !== id)
    this.executionOrders = this.executionOrders.map(e => {
      if (e.schemeId === id && !e.archived) {
        return { ...e, archived: true, archivedAt: Date.now() }
      }
      return e
    })

    if (this.selectedId === id) {
      this.selectedId = this.schemes.length > 0 ? this.schemes[0].id : null
    }
    if (this.workbenchSelectedId === id) {
      this.workbenchSelectedId = this.schemes.length > 0 ? this.schemes[0].id : null
    }
    if (this.selectedExecutionId && !this.executionOrders.find(e => e.id === this.selectedExecutionId && !e.archived)) {
      const visible = this.getFilteredExecutionOrders()
      this.selectedExecutionId = visible.length > 0 ? visible[0].id : null
    }
    this.selectedIds.delete(id)
    this.save()
    this.saveExecution()
    this.render()
  }

  private createNewScheme(): void {
    const newScheme: PatternScheme = {
      id: generateId(),
      name: '新方案',
      boxType: BOX_TYPES[0],
      mainColor: COLORS[0],
      secondaryColor: COLORS[3],
      lineMethod: '描金',
      coatingCount: null,
      durationHours: 4,
      targetAudience: '',
      operationReminder: '',
      status: '待试配',
      colorDescription: '',
      stepNotes: [{ step: 1, title: '制胎', note: '' }],
      riskLevel: '中',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      reviewRecords: [],
      fieldChanges: [],
      adjustmentReasons: [],
      adjustmentProgress: [],
      finalizedSummary: null
    }
    this.addScheme(newScheme)
  }

  private batchUpdateStatus(status: SchemeStatus): void {
    if (this.selectedIds.size === 0) return
    const filtered = this.getFilteredSchemes()
    const filteredIds = new Set(filtered.map(s => s.id))
    const toUpdate = Array.from(this.selectedIds).filter(id => filteredIds.has(id))

    if (toUpdate.length === 0) {
      alert('当前筛选结果中没有选中的方案')
      return
    }

    let adjustmentReason = ''
    if (status === '需调整') {
      const reason = prompt(`请输入这 ${toUpdate.length} 个方案的调整原因：`, '')
      if (reason === null) return
      if (!reason.trim()) {
        alert('请输入调整原因')
        return
      }
      adjustmentReason = reason.trim()
    }

    if (status === '已定稿') {
      const notReadySchemes: { id: string; name: string; issues: string[] }[] = []
      toUpdate.forEach(id => {
        const scheme = this.schemes.find(s => s.id === id)
        if (scheme && scheme.status !== '已定稿') {
          const readiness = getSchemeReadiness(scheme)
          if (!readiness.isReadyForFinal) {
            const issues: string[] = []
            if (readiness.blockingReasons.length > 0) issues.push(...readiness.blockingReasons)
            if (readiness.hasMissingInfo) issues.push('存在缺失的必填信息')
            if (readiness.hasDurationOverflow) issues.push(`预计时长 ${scheme.durationHours}h 超出建议上限`)
            if (readiness.hasColorConflict) issues.push('主辅色对比度较低，可能影响视觉层次')
            notReadySchemes.push({ id: scheme.id, name: scheme.name, issues })
          }
        }
      })
      this.batchForceFinalizeDetails = new Map(notReadySchemes.map(n => [n.id, n.issues]))

      if (notReadySchemes.length > 0) {
        let confirmMsg = `以下 ${notReadySchemes.length} 个方案暂不满足定稿条件：\n\n`
        notReadySchemes.slice(0, 5).forEach((item, idx) => {
          confirmMsg += `${idx + 1}. 「${item.name}」\n`
          item.issues.forEach(iss => { confirmMsg += `   • ${iss}\n` })
        })
        if (notReadySchemes.length > 5) {
          confirmMsg += `... 还有 ${notReadySchemes.length - 5} 个方案存在问题\n`
        }
        confirmMsg += `\n是否仍要将全部 ${toUpdate.length} 个方案强制标记为「已定稿」？\n\n确定后将自动生成定稿摘要和评审记录，强制定稿的风险和未解决问题将记录在变更轨迹中。`

        if (!confirm(confirmMsg)) return
      } else {
        if (!confirm(`确定将当前筛选结果中选中的 ${toUpdate.length} 个方案标记为「${status}」吗？\n\n确定后将自动生成定稿摘要和评审记录。`)) return
      }
    } else if (status === '需调整') {
      if (!confirm(`确定将当前筛选结果中选中的 ${toUpdate.length} 个方案标记为「${status}」吗？\n\n调整原因：${adjustmentReason}`)) return
    } else {
      if (!confirm(`确定将当前筛选结果中选中的 ${toUpdate.length} 个方案标记为「${status}」吗？`)) return
    }

    const toUpdateSet = new Set(toUpdate)
    const newReasonsMap = new Map<string, AdjustmentReason>()
    const batchTimestamp = Date.now()
    this.schemes = this.schemes.map(s => {
      if (toUpdateSet.has(s.id)) {
        const statusBefore = s.status
        let fieldChangeReason = adjustmentReason || undefined
        let reviewComment = `批量标记为「${status}」状态。`

        if (status === '已定稿') {
          const forceDetails = this.batchForceFinalizeDetails
          const isForced = forceDetails?.has(s.id)
          const schemeIssues = isForced ? forceDetails!.get(s.id)! : []
          const activeOrders = this.executionOrders.filter(e => e.schemeId === s.id && !e.archived)
          const completedOrders = activeOrders.filter(e => e.status === '已完成')
          const executionNote = completedOrders.length > 0
            ? `已完成${completedOrders.length}轮试制。`
            : '无试制完成记录。'

          if (isForced) {
            fieldChangeReason = `【批量强制定稿】未解决问题：${schemeIssues.join('；')}。${executionNote}`
            reviewComment = `【批量强制定稿】存在未解决问题：${schemeIssues.join('；')}。${executionNote}定稿摘要已自动生成，但可信度需人工复核。`
          } else {
            fieldChangeReason = `批量定稿。${executionNote}摘要已自动生成。`
            reviewComment = `批量标记为已定稿状态，自动生成定稿摘要。${executionNote}`
          }
        }

        const newFieldChange = this.generateFieldChange(s.id, 'status', statusBefore, status, '批量操作', fieldChangeReason)

        let updates: Partial<PatternScheme> = {
          status,
          updatedAt: batchTimestamp,
          fieldChanges: [...s.fieldChanges, newFieldChange],
          importIssues: undefined
        }

        if (status === '需调整' && statusBefore !== '需调整') {
          const newReason: AdjustmentReason = {
            id: generateId(),
            createdAt: batchTimestamp,
            content: adjustmentReason
          }
          newReasonsMap.set(s.id, newReason)
          updates.adjustmentReasons = [...s.adjustmentReasons, newReason]
        }

        if (status === '已定稿' && statusBefore !== '已定稿') {
          const summary = this.autoGenerateSummary(s)
          const isForced = this.batchForceFinalizeDetails?.has(s.id)
          const reviewRecord: ReviewRecord = {
            id: generateId(),
            timestamp: batchTimestamp,
            conclusion: isForced ? '待定' : '通过',
            reviewer: '批量操作',
            comment: reviewComment,
            statusBefore,
            statusAfter: '已定稿'
          }
          updates.finalizedSummary = summary
          updates.reviewRecords = [...s.reviewRecords, reviewRecord]
        }

        return { ...s, ...updates }
      }
      return s
    })

    this.selectedIds = new Set(
      Array.from(this.selectedIds).filter(id => filteredIds.has(id))
    )

    this.save()
    toUpdate.forEach(id => {
      this.syncExecutionOrdersWithScheme(id)
      const reason = newReasonsMap.get(id)
      if (reason) this.propagateAdjustmentReasonToOrders(id, reason)
    })
    this.batchForceFinalizeDetails = null
    this.render()
  }

  private toggleSelectAll(): void {
    const filtered = this.getFilteredSchemes()
    const allSelected = filtered.every(s => this.selectedIds.has(s.id))
    if (allSelected) {
      filtered.forEach(s => this.selectedIds.delete(s.id))
    } else {
      filtered.forEach(s => this.selectedIds.add(s.id))
    }
    this.render()
  }

  private renderReviewSection(scheme: PatternScheme, prefix: string = ''): string {
    const sortedRecords = [...scheme.reviewRecords].sort((a, b) => b.timestamp - a.timestamp)

    const conclusionOptions: ReviewConclusion[] = ['通过', '需调整', '待定', '驳回']

    return `
      <div class="detail-section">
        <div class="detail-section-title">
          <span>📋 评审记录</span>
          <span style="font-size:12px; color:var(--text-light); font-weight:normal">共 ${scheme.reviewRecords.length} 条</span>
        </div>

        <div class="review-timeline" style="margin-bottom:16px">
          ${sortedRecords.length === 0 ? `
            <div style="padding:16px; text-align:center; color:var(--text-muted); font-size:13px; background:var(--bg); border-radius:6px">
              暂无评审记录
            </div>
          ` : sortedRecords.map(record => `
            <div class="timeline-item" style="display:flex; gap:12px; padding:12px 0; border-bottom:1px dashed var(--border-light)">
              <div style="flex-shrink:0; width:8px; height:8px; border-radius:50%; background:${REVIEW_CONCLUSION_COLORS[record.conclusion]}; margin-top:8px"></div>
              <div style="flex:1">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px">
                  <span class="scheme-status" style="background:${REVIEW_CONCLUSION_COLORS[record.conclusion]}; font-size:11px; padding:2px 8px">${record.conclusion}</span>
                  <span style="font-weight:500; font-size:13px">${this.escapeHtml(record.reviewer)}</span>
                  <span style="color:var(--text-light); font-size:12px">${this.formatTimestamp(record.timestamp)}</span>
                </div>
                ${record.comment ? `<div style="font-size:13px; color:var(--text-secondary); margin-top:4px">${this.escapeHtml(record.comment)}</div>` : ''}
                <div style="font-size:12px; color:var(--text-muted); margin-top:4px">
                  状态变化：${record.statusBefore} → ${record.statusAfter}
                </div>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="review-form" style="background:var(--bg); padding:12px; border-radius:6px">
          <div style="font-size:13px; font-weight:500; margin-bottom:8px">添加评审记录</div>
          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px; margin-bottom:8px">
            <div>
              <label style="display:block; font-size:12px; color:var(--text-light); margin-bottom:4px">评审结论</label>
              <select id="${prefix}review-conclusion" style="width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:4px; font-size:13px">
                ${conclusionOptions.map(c => `<option value="${c}" style="color:${REVIEW_CONCLUSION_COLORS[c]}">${c}</option>`).join('')}
              </select>
            </div>
            <div>
              <label style="display:block; font-size:12px; color:var(--text-light); margin-bottom:4px">评审人</label>
              <input type="text" id="${prefix}review-reviewer" placeholder="请输入评审人姓名" style="width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:4px; font-size:13px">
            </div>
          </div>
          <div style="margin-bottom:8px">
            <label style="display:block; font-size:12px; color:var(--text-light); margin-bottom:4px">评审意见</label>
            <textarea id="${prefix}review-comment" rows="2" placeholder="请输入评审意见..." style="width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:4px; font-size:13px; resize:vertical"></textarea>
          </div>
          <button class="btn btn-sm btn-primary" id="${prefix}btn-add-review" style="width:100%">+ 添加评审记录</button>
        </div>
      </div>
    `
  }

  private renderChangeTimeline(scheme: PatternScheme): string {
    const sortedChanges = [...scheme.fieldChanges].sort((a, b) => b.timestamp - a.timestamp)

    return `
      <div class="detail-section">
        <div class="detail-section-title">
          <span>📝 变更轨迹</span>
          <span style="font-size:12px; color:var(--text-light); font-weight:normal">共 ${scheme.fieldChanges.length} 条变更</span>
        </div>

        <div class="change-timeline">
          ${sortedChanges.length === 0 ? `
            <div style="padding:16px; text-align:center; color:var(--text-muted); font-size:13px; background:var(--bg); border-radius:6px">
              暂无变更记录
            </div>
          ` : sortedChanges.map(change => `
            <div class="timeline-item" style="display:flex; gap:12px; padding:10px 0; border-bottom:1px dashed var(--border-light)">
              <div style="flex-shrink:0; width:6px; height:6px; border-radius:50%; background:var(--primary); margin-top:10px"></div>
              <div style="flex:1">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px">
                  <span style="font-weight:500; font-size:13px">${change.fieldLabel}</span>
                  <span style="color:var(--text-light); font-size:12px">${this.formatTimestamp(change.timestamp)}</span>
                  <span style="color:var(--text-muted); font-size:12px; margin-left:auto">操作人：${this.escapeHtml(change.operator)}</span>
                </div>
                <div style="font-size:12px; color:var(--text-secondary); display:flex; align-items:center; gap:6px; flex-wrap:wrap">
                  <span style="background:#FFF5F5; color:#C82506; padding:2px 6px; border-radius:3px">${this.escapeHtml(change.beforeValue)}</span>
                  <span style="color:var(--text-muted)">→</span>
                  <span style="background:#F0FFF4; color:#00A86B; padding:2px 6px; border-radius:3px">${this.escapeHtml(change.afterValue)}</span>
                </div>
                ${change.reason ? `<div style="font-size:12px; color:var(--text-muted); margin-top:4px">原因：${this.escapeHtml(change.reason)}</div>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `
  }

  private renderAdjustmentPanel(scheme: PatternScheme, prefix: string = ''): string {
    if (scheme.status !== '需调整') return ''

    const pendingReasons = [...scheme.adjustmentReasons]
    const recentProgress = [...scheme.adjustmentProgress].sort((a, b) => b.timestamp - a.timestamp).slice(0, 5)

    return `
      <div class="detail-section" style="background:#FFF5F5; border:1px solid #FFD6D6">
        <div class="detail-section-title" style="color:#C82506">
          <span>⚠ 调整处理面板</span>
          <span style="font-size:12px; font-weight:normal; color:#C82506">待处理原因：${pendingReasons.length} 项</span>
        </div>

        ${pendingReasons.length > 0 ? `
          <div style="margin-bottom:12px">
            <div style="font-size:12px; color:var(--text-light); margin-bottom:6px">待处理调整原因：</div>
            ${pendingReasons.map(r => `
              <div style="background:#fff; padding:8px 12px; border-radius:4px; font-size:13px; margin-bottom:6px; border-left:3px solid #C82506">
                <div style="display:flex; justify-content:space-between; align-items:center">
                  <span>${this.escapeHtml(r.content)}</span>
                  <span style="font-size:11px; color:var(--text-light)">${this.formatTimestamp(r.createdAt)}</span>
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${recentProgress.length > 0 ? `
          <div style="margin-bottom:12px">
            <div style="font-size:12px; color:var(--text-light); margin-bottom:6px">最近处理进展：</div>
            ${recentProgress.map(p => `
              <div style="background:#fff; padding:8px 12px; border-radius:4px; font-size:13px; margin-bottom:6px; border-left:3px solid #FFB61E">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px">
                  <span style="font-weight:500">${this.escapeHtml(p.operator)}</span>
                  <span style="font-size:11px; color:var(--text-light)">${this.formatTimestamp(p.timestamp)}</span>
                </div>
                <div style="color:var(--text-secondary)">${this.escapeHtml(p.content)}</div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        <div style="background:#fff; padding:12px; border-radius:6px">
          <div style="font-size:13px; font-weight:500; margin-bottom:8px">添加处理进展</div>
          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px; margin-bottom:8px">
            <div>
              <label style="display:block; font-size:12px; color:var(--text-light); margin-bottom:4px">处理人</label>
              <input type="text" id="${prefix}progress-operator" placeholder="请输入处理人姓名" style="width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:4px; font-size:13px">
            </div>
            <div></div>
          </div>
          <div style="margin-bottom:8px">
            <label style="display:block; font-size:12px; color:var(--text-light); margin-bottom:4px">进展说明</label>
            <textarea id="${prefix}progress-content" rows="2" placeholder="请描述当前处理进展..." style="width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:4px; font-size:13px; resize:vertical"></textarea>
          </div>
          <button class="btn btn-sm" id="${prefix}btn-add-progress" style="width:100%; background:#FFB61E; color:#fff; border-color:#FFB61E">+ 添加处理进展</button>
        </div>
      </div>
    `
  }

  private renderFinalizedSummarySection(scheme: PatternScheme, prefix: string = ''): string {
    const hasSummary = scheme.finalizedSummary !== null
    const isFinalOrHasSummary = scheme.status === '已定稿' || hasSummary
    if (!isFinalOrHasSummary) return ''

    const currentTab = this.summaryTabManager[scheme.id] || 'manager'

    return `
      <div class="detail-section" style="background:#F0FFF4; border:1px solid #B8E6C8">
        <div class="detail-section-title" style="color:#00A86B">
          <span>📄 定稿摘要</span>
          ${hasSummary ? `<span style="font-size:12px; font-weight:normal; color:#00A86B">生成时间：${this.formatTimestamp(scheme.finalizedSummary!.generatedAt)}</span>` : ''}
        </div>

        ${!hasSummary ? `
          <div style="text-align:center; padding:20px">
            <div style="color:var(--text-muted); font-size:13px; margin-bottom:12px">
              ${scheme.status === '已定稿' ? '尚未生成定稿摘要，点击下方按钮自动生成' : '可以生成定稿摘要以便查看'}
            </div>
            <button class="btn btn-sm btn-primary" id="${prefix}btn-gen-summary">自动生成定稿摘要</button>
          </div>
        ` : `
          <div class="summary-tabs" style="display:flex; gap:4px; margin-bottom:12px; border-bottom:1px solid var(--border-light)">
            <button class="summary-tab ${currentTab === 'manager' ? 'active' : ''}" data-summary-tab="manager" data-scheme-id="${scheme.id}" style="padding:6px 16px; border:none; background:${currentTab === 'manager' ? 'var(--primary)' : 'transparent'}; color:${currentTab === 'manager' ? '#fff' : 'var(--text-secondary)'}; border-radius:4px 4px 0 0; font-size:13px; cursor:pointer">
              👔 工坊视角
            </button>
            <button class="summary-tab ${currentTab === 'workbench' ? 'active' : ''}" data-summary-tab="workbench" data-scheme-id="${scheme.id}" style="padding:6px 16px; border:none; background:${currentTab === 'workbench' ? 'var(--primary)' : 'transparent'}; color:${currentTab === 'workbench' ? '#fff' : 'var(--text-secondary)'}; border-radius:4px 4px 0 0; font-size:13px; cursor:pointer">
              🔧 工位视角
            </button>
          </div>

          ${currentTab === 'manager' ? `
            <div class="summary-content" style="background:#fff; padding:12px; border-radius:6px">
              <div style="margin-bottom:12px">
                <div style="font-size:13px; font-weight:500; color:var(--text-primary); margin-bottom:6px">决策依据</div>
                <div style="font-size:13px; color:var(--text-secondary); line-height:1.6">${this.escapeHtml(scheme.finalizedSummary!.managerView.decisionBasis)}</div>
              </div>
              <div style="margin-bottom:12px">
                <div style="font-size:13px; font-weight:500; color:var(--text-primary); margin-bottom:6px">风险评估</div>
                <div style="font-size:13px; color:var(--text-secondary); line-height:1.6">${this.escapeHtml(scheme.finalizedSummary!.managerView.riskAssessment)}</div>
              </div>
              <div>
                <div style="font-size:13px; font-weight:500; color:var(--text-primary); margin-bottom:6px">关键亮点</div>
                <ul style="margin:0; padding-left:20px; font-size:13px; color:var(--text-secondary); line-height:1.8">
                  ${scheme.finalizedSummary!.managerView.keyHighlights.map(h => `<li>${this.escapeHtml(h)}</li>`).join('')}
                </ul>
              </div>
            </div>
          ` : `
            <div class="summary-content" style="background:#fff; padding:12px; border-radius:6px">
              <div style="margin-bottom:12px">
                <div style="font-size:13px; font-weight:500; color:var(--text-primary); margin-bottom:6px">执行标准</div>
                <div style="font-size:13px; color:var(--text-secondary); line-height:1.6">${this.escapeHtml(scheme.finalizedSummary!.workbenchView.executionStandard)}</div>
              </div>
              <div style="margin-bottom:12px">
                <div style="font-size:13px; font-weight:500; color:var(--text-primary); margin-bottom:6px">关键要点</div>
                <ul style="margin:0; padding-left:20px; font-size:13px; color:var(--text-secondary); line-height:1.8">
                  ${scheme.finalizedSummary!.workbenchView.keyPoints.map(k => `<li>${this.escapeHtml(k)}</li>`).join('')}
                </ul>
              </div>
              <div>
                <div style="font-size:13px; font-weight:500; color:var(--text-primary); margin-bottom:6px">质量要求</div>
                <div style="font-size:13px; color:var(--text-secondary); line-height:1.6">${this.escapeHtml(scheme.finalizedSummary!.workbenchView.qualityRequirements)}</div>
              </div>
            </div>
          `}
        `}
      </div>
    `
  }

  private render(): void {
    let html = ''

    if (this.currentView === 'manager') {
      html = this.renderManagerView()
    } else {
      html = this.renderWorkbenchView()
    }

    this.appElement.innerHTML = html
    this.bindEvents()
  }

  private renderManagerView(): string {
    const filtered = this.getFilteredSchemes()
    const filteredIds = new Set(filtered.map(s => s.id))

    if (this.selectedId !== null) {
      const stillInFiltered = filteredIds.has(this.selectedId)
      if (!stillInFiltered && filtered.length > 0) {
        this.selectedId = filtered[0].id
      } else if (!stillInFiltered) {
        this.selectedId = null
      }
    } else if (filtered.length > 0) {
      this.selectedId = filtered[0].id
    }

    this.selectedIds = new Set(
      Array.from(this.selectedIds).filter(id => filteredIds.has(id))
    )

    const allChecks = checkAllSchemes(this.schemes)
    const selectedScheme = this.getSelectedScheme()
    const selectedChecks = selectedScheme ? checkSingleScheme(selectedScheme) : []

    return `
      <header class="app-header">
        <div class="app-title">非遗漆艺盒纹样试配工作台</div>
        <div class="header-actions">
          <span style="font-size: 12px; color: var(--text-light);">
            共 ${this.schemes.length} 个方案
            ${allChecks.filter(c => c.type === 'error').length > 0 ? `· <span style="color:#C82506">${allChecks.filter(c => c.type === 'error').length} 个错误</span>` : ''}
            ${allChecks.filter(c => c.type === 'warning').length > 0 ? `· <span style="color:#E08B00">${allChecks.filter(c => c.type === 'warning').length} 个警告</span>` : ''}
          </span>
          <button class="btn btn-sm ${this.currentView === 'workbench' ? '' : 'btn-primary'}" id="btn-view-manager">纹样试配库</button>
          <button class="btn btn-sm ${this.currentView === 'workbench' ? 'btn-primary' : ''}" id="btn-view-workbench">工艺复核台</button>
          <button class="btn btn-sm" id="btn-import">导入 JSON</button>
          <input type="file" id="file-input" accept=".json" style="display:none">
          <button class="btn btn-sm" id="btn-export">导出 JSON</button>
          <button class="btn btn-sm" id="btn-finalized">定稿备料单</button>
          <button class="btn btn-primary btn-sm" id="btn-new">+ 新增方案</button>
        </div>
      </header>

      <div class="main-content">
        <aside class="sidebar">
          <div class="filter-section">
            <div class="filter-title">筛选条件</div>

            <div class="filter-row">
              <label>盒型</label>
              <select id="filter-boxType">
                <option value="">全部盒型</option>
                ${BOX_TYPES.map(bt => `<option value="${bt}" ${this.filters.boxType === bt ? 'selected' : ''}>${bt}</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>主色</label>
              <select id="filter-mainColor">
                <option value="">全部主色</option>
                ${COLORS.map(c => `<option value="${c.name}" ${this.filters.mainColor === c.name ? 'selected' : ''}>${c.name}</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>状态</label>
              <select id="filter-status">
                <option value="">全部状态</option>
                ${STATUSES.map(s => `<option value="${s}" ${this.filters.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>风险等级</label>
              <select id="filter-riskLevel">
                <option value="">全部等级</option>
                ${RISK_LEVELS.map(r => `<option value="${r}" ${this.filters.riskLevel === r ? 'selected' : ''}>${r}风险</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>时长范围（小时）</label>
              <div class="duration-range">
                <input type="number" id="filter-minDuration" placeholder="最小" value="${this.filters.minDuration ?? ''}" min="0" step="0.5">
                <span>-</span>
                <input type="number" id="filter-maxDuration" placeholder="最大" value="${this.filters.maxDuration ?? ''}" min="0" step="0.5">
              </div>
            </div>

            <div class="filter-row" style="margin-top:12px">
              <label style="display:flex; align-items:center; gap:6px; cursor:pointer">
                <input type="checkbox" id="filter-batchMode" ${this.batchMode ? 'checked' : ''}>
                批量操作模式
              </label>
            </div>
          </div>

          <div class="list-header">
            <div class="list-title">方案列表</div>
            <div class="list-count">${filtered.length} 项</div>
          </div>

          <div class="list-container" id="scheme-list">
            ${filtered.length === 0 ? `
              <div class="empty-state">
                <div class="empty-state-icon">📦</div>
                <div>暂无方案</div>
              </div>
            ` : filtered.map(scheme => {
              const checks = checkSingleScheme(scheme)
              const errors = checks.filter(c => c.type === 'error').length
              const warnings = checks.filter(c => c.type === 'warning').length
              const infos = checks.filter(c => c.type === 'info').length
              return `
                <div class="scheme-item ${this.selectedId === scheme.id ? 'selected' : ''} ${this.batchMode ? 'with-checkbox' : ''}"
                     data-id="${scheme.id}">
                  ${this.batchMode ? `<input type="checkbox" class="scheme-item-checkbox" data-id="${scheme.id}" ${this.selectedIds.has(scheme.id) ? 'checked' : ''}>` : ''}
                  <div class="scheme-item-header">
                    <div class="scheme-name">${this.escapeHtml(scheme.name)}</div>
                    <span class="scheme-status" style="background:${STATUS_COLOR_MAP[scheme.status]}">${scheme.status}</span>
                  </div>
                  <div class="scheme-meta">
                    <span>${scheme.boxType}</span>
                    <span class="scheme-colors">
                      <span class="color-swatch color-swatch-sm" style="background:${scheme.mainColor.hex}" title="${scheme.mainColor.name}"></span>
                      <span style="color:var(--text-muted)">+</span>
                      <span class="color-swatch color-swatch-sm" style="background:${scheme.secondaryColor.hex}" title="${scheme.secondaryColor.name}"></span>
                    </span>
                    <span>${scheme.durationHours}h</span>
                  </div>
                  ${errors + warnings + infos > 0 ? `
                    <div class="scheme-checks">
                      ${errors > 0 ? `<span class="check-badge check-error">✕ ${errors} 错误</span>` : ''}
                      ${warnings > 0 ? `<span class="check-badge check-warning">⚠ ${errors > 0 ? warnings + ' 警告' : warnings + ' 个警告'}</span>` : ''}
                      ${infos > 0 && errors === 0 && warnings === 0 ? `<span class="check-badge check-info">ℹ ${infos}</span>` : ''}
                    </div>
                  ` : ''}
                </div>
              `
            }).join('')}
          </div>

          ${this.batchMode ? `
            <div class="batch-actions">
              <label>
                <input type="checkbox" id="select-all" ${filtered.length > 0 && filtered.every(s => this.selectedIds.has(s.id)) ? 'checked' : ''}>
                全选
              </label>
              <span style="font-size:12px;color:var(--text-light);margin-left:auto">已选 ${this.selectedIds.size} 项</span>
              <button class="btn btn-sm" data-batch-status="待试配">待试配</button>
              <button class="btn btn-sm" data-batch-status="已定稿">已定稿</button>
              <button class="btn btn-sm" data-batch-status="需调整">需调整</button>
              <button class="btn btn-sm" data-batch-status="仅展示">仅展示</button>
            </div>
          ` : ''}
        </aside>

        <main class="detail-panel">
          ${selectedScheme ? this.renderManagerDetail(selectedScheme, selectedChecks) : `
            <div class="empty-state">
              <div class="empty-state-icon">🎨</div>
              <div>请选择或创建一个纹样方案</div>
            </div>
          `}
        </main>
      </div>

      ${this.showFinalizedModal ? this.renderFinalizedModal() : ''}
      ${this.showImportModal ? this.renderImportModal() : ''}
    `
  }

  private renderManagerDetail(scheme: PatternScheme, checks: ReturnType<typeof checkSingleScheme>): string {
    return `
      <div class="detail-header">
        <div class="detail-title">
          <input type="text" id="detail-name" value="${this.escapeHtml(scheme.name)}" 
                 style="font-size:18px; font-weight:600; border:none; background:transparent; padding:4px 8px; border-radius:4px; min-width:200px"
                 onfocus="this.style.background='var(--bg)'" onblur="this.style.background='transparent'">
          <span class="scheme-status" style="background:${STATUS_COLOR_MAP[scheme.status]}; font-size:12px; padding:4px 10px">${scheme.status}</span>
        </div>
        <div class="detail-actions">
          <button class="btn btn-sm" id="btn-duplicate">复制</button>
          <button class="btn btn-sm" id="btn-delete" style="color:#C82506; border-color:#E8B0B0">删除</button>
        </div>
      </div>

      <div class="detail-body">
        ${checks.length > 0 ? `
          <div class="detail-section checks-panel">
            <div class="detail-section-title">
              <span>⚠ 检查提醒</span>
              <button class="btn btn-sm" id="btn-toggle-checks" style="font-size:11px">${this.showChecks ? '收起' : '展开'}</button>
            </div>
            ${this.showChecks ? `
              ${checks.map(check => `
                <div class="check-item ${check.type}">
                  <span class="check-icon">
                    ${check.type === 'error' ? '✕' : check.type === 'warning' ? '⚠' : 'ℹ'}
                  </span>
                  <span>${check.message}</span>
                </div>
              `).join('')}
            ` : ''}
          </div>
        ` : ''}

        <div class="detail-section">
          <div class="detail-section-title">基本信息</div>
          <div class="detail-grid">
            <div class="detail-field">
              <label>盒型</label>
              <select id="detail-boxType">
                ${BOX_TYPES.map(bt => `<option value="${bt}" ${scheme.boxType === bt ? 'selected' : ''}>${bt}</option>`).join('')}
              </select>
            </div>
            <div class="detail-field">
              <label>描线方式</label>
              <select id="detail-lineMethod">
                ${LINE_METHODS.map(lm => `<option value="${lm}" ${scheme.lineMethod === lm ? 'selected' : ''}>${lm}</option>`).join('')}
              </select>
            </div>
            <div class="detail-field">
              <label>罩面次数</label>
              <input type="number" id="detail-coatingCount" value="${scheme.coatingCount ?? ''}" placeholder="未填写" min="0" step="1">
            </div>
            <div class="detail-field">
              <label>预计完成时长（小时）</label>
              <input type="number" id="detail-durationHours" value="${scheme.durationHours}" min="0" step="0.5">
            </div>
            <div class="detail-field">
              <label>适合人群</label>
              <input type="text" id="detail-targetAudience" value="${this.escapeHtml(scheme.targetAudience)}" placeholder="如：初学者 / 中级爱好者">
            </div>
            <div class="detail-field">
              <label>风险等级</label>
              <select id="detail-riskLevel">
                ${RISK_LEVELS.map(r => `<option value="${r}" ${scheme.riskLevel === r ? 'selected' : ''}>${r}风险</option>`).join('')}
              </select>
            </div>
            <div class="detail-field">
              <label>状态</label>
              <select id="detail-status">
                ${STATUSES.map(s => `<option value="${s}" ${scheme.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">配色方案</div>
          <div class="detail-grid">
            <div class="detail-field">
              <label>主色</label>
              <div class="color-selector">
                <span class="color-swatch" style="background:${scheme.mainColor.hex}; width:28px; height:28px"></span>
                <span style="font-weight:500">${scheme.mainColor.name}</span>
              </div>
              <div class="color-picker-grid" id="mainColor-picker">
                ${COLORS.map(c => `
                  <div class="color-option ${scheme.mainColor.name === c.name ? 'selected' : ''}"
                       data-color-name="${c.name}" data-color-hex="${c.hex}" data-color-target="main"
                       style="background:${c.hex}" title="${c.name}"></div>
                `).join('')}
              </div>
            </div>
            <div class="detail-field">
              <label>辅色</label>
              <div class="color-selector">
                <span class="color-swatch" style="background:${scheme.secondaryColor.hex}; width:28px; height:28px"></span>
                <span style="font-weight:500">${scheme.secondaryColor.name}</span>
              </div>
              <div class="color-picker-grid" id="secondaryColor-picker">
                ${COLORS.map(c => `
                  <div class="color-option ${scheme.secondaryColor.name === c.name ? 'selected' : ''}"
                       data-color-name="${c.name}" data-color-hex="${c.hex}" data-color-target="secondary"
                       style="background:${c.hex}" title="${c.name}"></div>
                `).join('')}
              </div>
            </div>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">操作提醒</div>
          <div class="detail-field">
            <textarea id="detail-operationReminder" rows="2" placeholder="填写操作注意事项...">${this.escapeHtml(scheme.operationReminder)}</textarea>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">配色说明</div>
          <div class="detail-field">
            <textarea id="detail-colorDescription" rows="3" placeholder="描述整体配色风格和意境...">${this.escapeHtml(scheme.colorDescription)}</textarea>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">
            <span>步骤备注</span>
            <span style="font-size:12px; color:var(--text-light); font-weight:normal">共 ${scheme.stepNotes.length} 步</span>
          </div>
          <ul class="steps-list" id="steps-list">
            ${scheme.stepNotes.map((step, idx) => `
              <li class="step-item" data-step-index="${idx}">
                <div class="step-number">${step.step}</div>
                <div class="step-content">
                  <input type="text" class="step-title-input" data-field="title" data-step-index="${idx}" 
                         value="${this.escapeHtml(step.title)}" placeholder="步骤标题">
                  <textarea class="step-note-input" data-field="note" data-step-index="${idx}"
                            placeholder="填写本步骤的详细说明和注意事项...">${this.escapeHtml(step.note)}</textarea>
                </div>
                <div class="step-actions">
                  <button class="icon-btn" data-step-action="up" data-step-index="${idx}" title="上移" ${idx === 0 ? 'disabled' : ''}>↑</button>
                  <button class="icon-btn" data-step-action="down" data-step-index="${idx}" title="下移" ${idx === scheme.stepNotes.length - 1 ? 'disabled' : ''}>↓</button>
                  <button class="icon-btn" data-step-action="delete" data-step-index="${idx}" title="删除">✕</button>
                </div>
              </li>
            `).join('')}
          </ul>
          <button class="add-step-btn" id="btn-add-step">+ 添加步骤</button>
        </div>

        ${this.renderReviewSection(scheme, '')}
        ${this.renderChangeTimeline(scheme)}
        ${this.renderAdjustmentPanel(scheme, '')}
        ${this.renderFinalizedSummarySection(scheme, '')}
      </div>
    `
  }

  private renderWorkbenchView(): string {
    const filtered = this.getWorkbenchFilteredSchemes()
    const filteredIds = new Set(filtered.map(s => s.id))

    if (this.workbenchSelectedId !== null) {
      const stillInFiltered = filteredIds.has(this.workbenchSelectedId)
      if (!stillInFiltered && filtered.length > 0) {
        this.workbenchSelectedId = filtered[0].id
      } else if (!stillInFiltered) {
        this.workbenchSelectedId = null
      }
    } else if (filtered.length > 0) {
      this.workbenchSelectedId = filtered[0].id
    }

    const allChecks = checkAllSchemes(this.schemes)
    const priorityCount = this.schemes.filter(s => isPriorityScheme(s)).length

    return `
      <header class="app-header workbench-header">
        <div class="app-title">
          <span>漆艺工艺复核台</span>
          <span class="header-subtitle">面向漆艺师/工坊负责人 · 复核纹样试配与定稿依据</span>
        </div>
        <div class="header-actions">
          <span style="font-size: 12px; color: var(--text-light);">
            共 ${this.schemes.length} 个方案
            ${priorityCount > 0 ? `· <span style="color:#C82506">${priorityCount} 项待处理</span>` : ''}
            ${allChecks.filter(c => c.type === 'error').length > 0 ? `· <span style="color:#C82506">${allChecks.filter(c => c.type === 'error').length} 个错误</span>` : ''}
          </span>
          <button class="btn btn-sm ${this.currentView === 'manager' ? '' : 'btn-primary'}" id="btn-view-workbench">工艺复核台</button>
          <button class="btn btn-sm ${this.currentView === 'manager' ? 'btn-primary' : ''}" id="btn-view-manager">纹样试配库</button>
        </div>
      </header>

      <div class="workbench-tabs">
        <button class="workbench-tab ${this.workbenchTab === 'list' ? 'active' : ''}" data-wb-tab="list">
          📋 工艺复核
        </button>
        <button class="workbench-tab ${this.workbenchTab === 'execution' ? 'active' : ''}" data-wb-tab="execution">
          🔧 试制任务
          ${this.executionOrders.filter(e => e.status === '执行中' || e.status === '待执行' || e.status === '需返工').length > 0 ? `<span class="wb-priority-badge">${this.executionOrders.filter(e => e.status === '执行中' || e.status === '待执行' || e.status === '需返工').length}</span>` : ''}
        </button>
        <button class="workbench-tab ${this.workbenchTab === 'summary' ? 'active' : ''}" data-wb-tab="summary">
          📊 定稿备料
        </button>
      </div>

      ${this.workbenchTab === 'list' ? this.renderWorkbenchList(filtered) : this.workbenchTab === 'execution' ? this.renderExecutionView() : this.renderWorkbenchSummary()}
    `
  }

  private renderWorkbenchList(filtered: PatternScheme[]): string {
    const selectedScheme = this.getWorkbenchSelectedScheme()
    const priorityCount = this.schemes.filter(s => isPriorityScheme(s)).length

    return `
      <div class="main-content">
        <aside class="sidebar workbench-sidebar">
          <div class="filter-section">
            <div class="filter-title">快速筛选</div>

            <div class="workbench-view-toggle">
              <button class="wb-view-btn ${this.workbenchView === 'priority' ? 'active' : ''}" data-wb-view="priority">
                🔔 待处理优先
                ${priorityCount > 0 ? `<span class="wb-priority-badge">${priorityCount}</span>` : ''}
              </button>
              <button class="wb-view-btn ${this.workbenchView === 'all' ? 'active' : ''}" data-wb-view="all">
                📁 全部方案
              </button>
            </div>

            <div class="filter-row">
              <label>盒型</label>
              <select id="wb-filter-boxType">
                <option value="">全部盒型</option>
                ${BOX_TYPES.map(bt => `<option value="${bt}" ${this.workbenchFilters.boxType === bt ? 'selected' : ''}>${bt}</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>主色</label>
              <select id="wb-filter-mainColor">
                <option value="">全部主色</option>
                ${COLORS.map(c => `<option value="${c.name}" ${this.workbenchFilters.mainColor === c.name ? 'selected' : ''}>${c.name}</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>风险等级</label>
              <select id="wb-filter-riskLevel">
                <option value="">全部等级</option>
                ${RISK_LEVELS.map(r => `<option value="${r}" ${this.workbenchFilters.riskLevel === r ? 'selected' : ''}>${r}风险</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>状态</label>
              <select id="wb-filter-status">
                <option value="">全部状态</option>
                ${STATUSES.map(s => `<option value="${s}" ${this.workbenchFilters.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>预计时长（小时）</label>
              <div class="duration-range">
                <input type="number" id="wb-filter-minDuration" placeholder="最小" value="${this.workbenchFilters.minDuration ?? ''}" min="0" step="0.5">
                <span>-</span>
                <input type="number" id="wb-filter-maxDuration" placeholder="最大" value="${this.workbenchFilters.maxDuration ?? ''}" min="0" step="0.5">
              </div>
            </div>
          </div>

          <div class="list-header">
            <div class="list-title">${this.workbenchView === 'priority' ? '待处理方案' : '方案列表'}</div>
            <div class="list-count">${filtered.length} 项</div>
          </div>

          <div class="list-container" id="wb-scheme-list">
            ${filtered.length === 0 ? `
              <div class="empty-state">
                <div class="empty-state-icon">${this.workbenchView === 'priority' ? '✅' : '📦'}</div>
                <div>${this.workbenchView === 'priority' ? '当前没有待处理的方案' : '暂无方案'}</div>
              </div>
            ` : filtered.map(scheme => {
              const checks = checkSingleScheme(scheme)
              const readiness = getSchemeReadiness(scheme)
              const errors = checks.filter(c => c.type === 'error').length
              const warnings = checks.filter(c => c.type === 'warning').length
              const infos = checks.filter(c => c.type === 'info').length
              const totalChecks = errors + warnings + infos
              const isPriority = isPriorityScheme(scheme)
              return `
                <div class="wb-scheme-item ${this.workbenchSelectedId === scheme.id ? 'selected' : ''} ${isPriority ? 'priority' : ''}"
                     data-wb-id="${scheme.id}">
                  <div class="wb-scheme-header">
                    <div class="wb-scheme-name">
                      ${isPriority ? '<span class="priority-dot" title="待处理"></span>' : ''}
                      ${this.escapeHtml(scheme.name)}
                    </div>
                    <span class="scheme-status" style="background:${STATUS_COLOR_MAP[scheme.status]}">${scheme.status}</span>
                  </div>
                  <div class="wb-scheme-meta">
                    <span class="wb-meta-box">${scheme.boxType}</span>
                    <span class="wb-meta-risk" style="color:${RISK_COLOR_MAP[scheme.riskLevel]}">${scheme.riskLevel}风险</span>
                    <span class="wb-meta-duration">${scheme.durationHours}h</span>
                  </div>
                  <div class="wb-scheme-colors">
                    <span class="color-swatch color-swatch-sm" style="background:${scheme.mainColor.hex}" title="主色: ${scheme.mainColor.name}"></span>
                    <span style="color:var(--text-muted); font-size:11px">+</span>
                    <span class="color-swatch color-swatch-sm" style="background:${scheme.secondaryColor.hex}" title="辅色: ${scheme.secondaryColor.name}"></span>
                    <span style="margin-left:4px; font-size:11px; color:var(--text-muted)">${scheme.lineMethod}</span>
                  </div>
                  <div class="wb-scheme-footer">
                    ${totalChecks > 0 ? `
                      <span class="check-badge ${errors > 0 ? 'check-error' : warnings > 0 ? 'check-warning' : 'check-info'}">
                        ${errors > 0 ? '⚠' : warnings > 0 ? '⚠' : 'ℹ'} ${totalChecks} 项提醒
                      </span>
                    ` : '<span class="check-badge check-info">无检查提醒</span>'}
                    ${readiness.isReadyForFinal ? (
                      '<span class="wb-readiness ready">✓ 可定稿</span>'
                    ) : (
                      '<span class="wb-readiness not-ready">✕ 暂不可定稿</span>'
                    )}
                  </div>
                  ${isPriority ? this.renderPriorityTags(readiness) : ''}
                </div>
              `
            }).join('')}
          </div>
        </aside>

        <main class="detail-panel workbench-detail">
          ${selectedScheme ? this.renderWorkbenchDetail(selectedScheme) : `
            <div class="empty-state">
              <div class="empty-state-icon">🔍</div>
              <div>请从左侧选择一个方案进行评审</div>
            </div>
          `}
        </main>
      </div>
    `
  }

  private renderPriorityTags(readiness: SchemeReadiness): string {
    const tags: string[] = []
    if (readiness.hasMissingInfo) tags.push('<span class="priority-tag missing">缺失信息</span>')
    if (readiness.hasDurationOverflow) tags.push('<span class="priority-tag duration">时长超限</span>')
    if (readiness.hasColorConflict) tags.push('<span class="priority-tag color">配色冲突</span>')
    if (readiness.hasInsufficientAdjustment) tags.push('<span class="priority-tag adjust">调整不足</span>')
    if (readiness.blockingReasons.length > 0 && tags.length === 0) tags.push('<span class="priority-tag missing">存在问题</span>')
    return `<div class="priority-tags">${tags.join('')}</div>`
  }

  private renderWorkbenchDetail(scheme: PatternScheme): string {
    const checks = checkSingleScheme(scheme)
    const readiness = getSchemeReadiness(scheme)

    return `
      <div class="detail-header workbench-detail-header">
        <div class="detail-title">
          <span style="font-size:18px; font-weight:600">${this.escapeHtml(scheme.name)}</span>
          <span class="scheme-status" style="background:${STATUS_COLOR_MAP[scheme.status]}; font-size:12px; padding:4px 10px">${scheme.status}</span>
          <span class="wb-risk-badge" style="background:${RISK_COLOR_MAP[scheme.riskLevel]}20; color:${RISK_COLOR_MAP[scheme.riskLevel]}; border:1px solid ${RISK_COLOR_MAP[scheme.riskLevel]}40">
            ${scheme.riskLevel}风险
          </span>
        </div>
        <div class="detail-actions">
          <button class="btn btn-sm" id="wb-btn-duplicate">复制</button>
          ${(scheme.status === '待试配' || scheme.status === '需调整') ? `
            <button class="btn btn-sm btn-primary" id="wb-btn-create-execution" 
              ${this.executionOrders.some(e => e.schemeId === scheme.id) ? '' : ''}>
              ${this.executionOrders.some(e => e.schemeId === scheme.id) ? '🔄 重新生成试制任务' : '📋 生成试制任务'}
            </button>
          ` : ''}
          <button class="btn btn-sm" id="wb-btn-delete" style="color:#C82506; border-color:#E8B0B0">删除</button>
        </div>
      </div>

      <div class="detail-body">
        ${readiness.isReadyForFinal ? `
          <div class="wb-readiness-panel ready-panel">
            <div class="wb-readiness-icon">✓</div>
            <div>
              <div class="wb-readiness-title">该方案满足定稿条件</div>
              <div class="wb-readiness-desc">信息完整、无冲突，可以进入执行阶段</div>
            </div>
          </div>
        ` : `
          <div class="wb-readiness-panel not-ready-panel">
            <div class="wb-readiness-icon">!</div>
            <div>
              <div class="wb-readiness-title">该方案暂不满足定稿条件</div>
              <div class="wb-readiness-desc">存在以下问题需要处理：</div>
              <ul class="wb-readiness-list">
                ${readiness.blockingReasons.map(r => `<li>✕ ${this.escapeHtml(r)}</li>`).join('')}
                ${readiness.hasMissingInfo ? '<li>⚠ 存在缺失的必填信息</li>' : ''}
                ${readiness.hasDurationOverflow ? `<li>⚠ 预计时长 ${scheme.durationHours}h 超出建议上限 ${MAX_ACTIVITY_DURATION}h</li>` : ''}
                ${readiness.hasColorConflict ? '<li>⚠ 主辅色对比度较低，可能影响视觉层次</li>' : ''}
                ${readiness.hasInsufficientAdjustment ? '<li>ℹ 状态为「需调整」但未发现调整说明内容</li>' : ''}
                ${readiness.blockingReasons.length === 0 && !readiness.hasMissingInfo && !readiness.hasDurationOverflow && !readiness.hasColorConflict && !readiness.hasInsufficientAdjustment ? '<li>ℹ 当前状态不允许定稿</li>' : ''}
              </ul>
            </div>
          </div>
        `}

        ${checks.length > 0 ? `
          <div class="detail-section checks-panel">
            <div class="detail-section-title">
              <span>⚠ 检查提醒 (${checks.length})</span>
            </div>
            ${checks.map(check => `
              <div class="check-item ${check.type}">
                <span class="check-icon">
                  ${check.type === 'error' ? '✕' : check.type === 'warning' ? '⚠' : 'ℹ'}
                </span>
                <span>${check.message}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}

        <div class="wb-status-actions">
          <div class="detail-section-title">快速标记状态</div>
          <div class="wb-status-buttons">
            ${STATUSES.map(status => `
              <button class="wb-status-btn ${scheme.status === status ? 'active' : ''}" 
                      data-wb-status="${status}"
                      style="--status-color: ${STATUS_COLOR_MAP[status]}">
                ${status}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">基本信息</div>
          <div class="detail-grid">
            <div class="detail-field">
              <label>盒型</label>
              <div class="field-value">${scheme.boxType}</div>
            </div>
            <div class="detail-field">
              <label>描线方式</label>
              <div class="field-value">${scheme.lineMethod}</div>
            </div>
            <div class="detail-field">
              <label>罩面次数</label>
              <div class="field-value">${scheme.coatingCount !== null ? scheme.coatingCount + ' 次' : '<span style="color:#C82506">未填写</span>'}</div>
            </div>
            <div class="detail-field">
              <label>预计完成时长</label>
              <div class="field-value ${scheme.durationHours > MAX_ACTIVITY_DURATION ? 'text-warning' : ''}">
                ${scheme.durationHours} 小时
                ${scheme.durationHours > MAX_ACTIVITY_DURATION ? ' ⚠ 超限' : ''}
              </div>
            </div>
            <div class="detail-field">
              <label>适合人群</label>
              <div class="field-value">${this.escapeHtml(scheme.targetAudience) || '<span style="color:#C82506">未填写</span>'}</div>
            </div>
            <div class="detail-field">
              <label>风险等级</label>
              <div class="field-value" style="color:${RISK_COLOR_MAP[scheme.riskLevel]}; font-weight:600">
                ${scheme.riskLevel}风险
              </div>
            </div>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">配色方案</div>
          <div class="wb-colors-display">
            <div class="wb-color-card">
              <div class="wb-color-label">主色</div>
              <div class="color-swatch" style="width:64px; height:64px; border-radius:8px; background:${scheme.mainColor.hex}"></div>
              <div class="wb-color-name">${scheme.mainColor.name}</div>
              <div class="wb-color-hex">${scheme.mainColor.hex}</div>
            </div>
            <div class="wb-color-plus">+</div>
            <div class="wb-color-card">
              <div class="wb-color-label">辅色</div>
              <div class="color-swatch" style="width:64px; height:64px; border-radius:8px; background:${scheme.secondaryColor.hex}"></div>
              <div class="wb-color-name">${scheme.secondaryColor.name}</div>
              <div class="wb-color-hex">${scheme.secondaryColor.hex}</div>
            </div>
            <div class="wb-color-preview">
              <div class="wb-color-label">配色预览</div>
              <div class="wb-preview-box" style="background:linear-gradient(135deg, ${scheme.mainColor.hex} 0%, ${scheme.mainColor.hex} 50%, ${scheme.secondaryColor.hex} 50%, ${scheme.secondaryColor.hex} 100%)"></div>
              ${readiness.hasColorConflict ? '<div class="wb-color-conflict">⚠ 对比度较低</div>' : '<div class="wb-color-ok">✓ 对比度良好</div>'}
            </div>
          </div>
          <div class="detail-field" style="margin-top:16px">
            <label>配色说明</label>
            <div class="wb-text-content">${this.escapeHtml(scheme.colorDescription) || '<span style="color:#C82506">未填写</span>'}</div>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">
            <span>工艺步骤</span>
            <span style="font-size:12px; color:var(--text-light); font-weight:normal">共 ${scheme.stepNotes.length} 步</span>
          </div>
          <ul class="wb-steps-list">
            ${scheme.stepNotes.map((step, idx) => `
              <li class="wb-step-item">
                <div class="wb-step-number">${step.step}</div>
                <div class="wb-step-content">
                  <div class="wb-step-title">${this.escapeHtml(step.title) || '<span style="color:#C82506">未填写标题</span>'}</div>
                  <div class="wb-step-note">${this.escapeHtml(step.note) || '<span style="color:#C82506">未填写备注</span>'}</div>
                </div>
              </li>
            `).join('')}
          </ul>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">操作提醒</div>
          <div class="wb-text-content ${!scheme.operationReminder.trim() ? 'text-warning' : ''}">
            ${this.escapeHtml(scheme.operationReminder) || '<span style="color:#C82506">未填写</span>'}
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">风险说明</div>
          <div class="wb-risk-content">
            <div class="wb-risk-level">
              <span style="font-size:12px; color:var(--text-light)">风险等级：</span>
              <span style="color:${RISK_COLOR_MAP[scheme.riskLevel]}; font-weight:600; font-size:16px">${scheme.riskLevel}风险</span>
            </div>
            <div class="wb-risk-desc">
              ${scheme.riskLevel === '高' ? '该方案工艺复杂度高，对制作人员技术要求高，建议在经验丰富的工艺师指导下进行。' : ''}
              ${scheme.riskLevel === '中' ? '该方案存在一定工艺难度，需按规范操作，注意关键环节质量把控。' : ''}
              ${scheme.riskLevel === '低' ? '该方案工艺难度较低，适合常规制作流程，风险可控。' : ''}
            </div>
          </div>
        </div>

        ${this.renderReviewSection(scheme, 'wb-')}
        ${this.renderChangeTimeline(scheme)}
        ${this.renderAdjustmentPanel(scheme, 'wb-')}
        ${this.renderFinalizedSummarySection(scheme, 'wb-')}
      </div>
    `
  }

  private renderWorkbenchSummary(): string {
    const summary = generateMaterialSummary(this.schemes, this.executionOrders)
    const readySchemes = summary.readySchemes
    const hoursDiff = summary.totalActualHours - summary.totalEstimatedHours

    return `
      <div class="workbench-summary">
        <div class="wb-summary-header">
          <div class="wb-summary-title">📊 漆艺定稿备料统计</div>
          <div class="wb-summary-subtitle">仅汇总已定稿且试制验证通过的方案，便于工坊提前核对色漆、盒型与制作工时</div>
        </div>

        <div class="wb-summary-overview">
          <div class="wb-overview-card">
            <div class="wb-overview-value">${summary.finalizedTotal}</div>
            <div class="wb-overview-label">已定稿总数</div>
          </div>
          <div class="wb-overview-card accent">
            <div class="wb-overview-value" style="color:#00A86B">${summary.totalSchemes}</div>
            <div class="wb-overview-label">可备料方案</div>
          </div>
          <div class="wb-overview-card">
            <div class="wb-overview-value">${summary.totalEstimatedHours}h</div>
            <div class="wb-overview-label">预计工时</div>
          </div>
          <div class="wb-overview-card">
            <div class="wb-overview-value" style="${hoursDiff > 0 ? 'color:#C82506' : 'color:#00A86B'}">${summary.totalActualHours.toFixed(1)}h</div>
            <div class="wb-overview-label">实际工时${hoursDiff > 0 ? '（超支）' : hoursDiff < 0 ? '（节省）' : ''}</div>
          </div>
          <div class="wb-overview-card">
            <div class="wb-overview-value">${summary.boxTypeSummary.length}</div>
            <div class="wb-overview-label">盒型种类</div>
          </div>
          <div class="wb-overview-card">
            <div class="wb-overview-value">${summary.mainColors.length}</div>
            <div class="wb-overview-label">主色种类</div>
          </div>
        </div>

        <div class="wb-summary-grid">
          <div class="detail-section">
            <div class="detail-section-title">📦 盒型分布（基于可备料方案）</div>
            <div class="wb-distribution-list">
              ${summary.boxTypeSummary.length > 0 ? summary.boxTypeSummary.map(item => `
                <div class="wb-dist-item">
                  <div class="wb-dist-label">${item.type}</div>
                  <div class="wb-dist-bar">
                    <div class="wb-dist-bar-fill" style="width:${summary.totalSchemes > 0 ? (item.count / summary.totalSchemes) * 100 : 0}%"></div>
                  </div>
                  <div class="wb-dist-value">${item.count} 个</div>
                </div>
              `).join('') : '<div style="color:var(--text-muted)">暂无可备料方案</div>'}
            </div>
          </div>

          <div class="detail-section">
            <div class="detail-section-title">✒️ 描线方式统计</div>
            <div class="wb-line-methods">
              ${summary.lineMethods.length > 0 ? summary.lineMethods.map(m => `
                <div class="wb-line-card">
                  <div class="wb-line-name">${m.method}</div>
                  <div class="wb-line-count">${m.count} 个方案</div>
                  <div class="wb-line-bar">
                    <div class="wb-line-bar-fill" style="width:${summary.totalSchemes > 0 ? (m.count / summary.totalSchemes) * 100 : 0}%"></div>
                  </div>
                </div>
              `).join('') : '<div style="color:var(--text-muted)">暂无可备料方案</div>'}
            </div>
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">🎨 主色用量概览</div>
          <div class="material-summary-grid">
            ${summary.mainColors.length > 0 ? summary.mainColors.map(m => {
              const color = COLORS.find(c => c.name === m.color)
              return `
                <div class="material-card">
                  <div class="material-color" style="background:${color?.hex || '#ccc'}"></div>
                  <div class="material-info">
                    <div class="material-name">${m.color}</div>
                    <div class="material-count">${m.count} 个方案 · ${m.boxTypes.join('、')}</div>
                  </div>
                </div>
              `
            }).join('') : '<div style="color:var(--text-muted)">暂无可备料方案</div>'}
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">🎨 辅色用量概览</div>
          <div class="material-summary-grid">
            ${summary.secondaryColors.length > 0 ? summary.secondaryColors.map(m => {
              const color = COLORS.find(c => c.name === m.color)
              return `
                <div class="material-card">
                  <div class="material-color" style="background:${color?.hex || '#ccc'}"></div>
                  <div class="material-info">
                    <div class="material-name">${m.color}</div>
                    <div class="material-count">${m.count} 个方案 · ${m.boxTypes.join('、')}</div>
                  </div>
                </div>
              `
            }).join('') : '<div style="color:var(--text-muted)">暂无可备料方案</div>'}
          </div>
        </div>

        <div class="detail-section">
          <div class="detail-section-title">📋 可备料方案明细（共 ${readySchemes.length} 个，均已通过试制验证）</div>
          <table class="finalized-table">
            <thead>
              <tr>
                <th>序号</th>
                <th>方案名称</th>
                <th>盒型</th>
                <th>主色</th>
                <th>辅色</th>
                <th>描线</th>
                <th>罩面</th>
                <th>预计时长</th>
                <th>实际工时</th>
                <th>试制轮次</th>
                <th>适合人群</th>
              </tr>
            </thead>
            <tbody>
              ${readySchemes.length > 0 ? readySchemes.map((s, i) => {
                const info = summary.executionInfoMap.get(s.id)!
                const actualH = info.actualHours || 0
                const overtime = actualH > s.durationHours
                return `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong>${this.escapeHtml(s.name)}</strong></td>
                  <td>${s.boxType}</td>
                  <td>${s.mainColor.name}</td>
                  <td>${s.secondaryColor.name}</td>
                  <td>${s.lineMethod}</td>
                  <td>${s.coatingCount ?? '-'}次</td>
                  <td>${s.durationHours}h</td>
                  <td style="${overtime ? 'color:#C82506; font-weight:600' : 'color:#00A86B'}">${actualH.toFixed(1)}h${overtime ? ' ⚠' : ''}</td>
                  <td>${info.totalRounds}轮${info.reworkCount > 0 ? `（返工${info.reworkCount}）` : ''}</td>
                  <td>${this.escapeHtml(s.targetAudience) || '-'}</td>
                </tr>
              `
              }).join('') : `
                <tr>
                  <td colspan="11" style="text-align:center; color:var(--text-muted); padding:20px">暂无可备料方案，请先完成试制验证</td>
                </tr>
              `}
            </tbody>
          </table>
        </div>

        ${summary.excludedSchemes.length > 0 ? `
          <div class="detail-section" style="background: #FFF8F0; border: 1px solid #FFE0B8">
            <div class="detail-section-title" style="color: #C82506">⚠ 暂不可备料的已定稿方案（${summary.excludedSchemes.length} 个）</div>
            ${summary.excludedSchemes.map(item => `
              <div style="padding: 8px 0; border-bottom: 1px dashed #FFD6D6; font-size: 13px">
                <div style="font-weight: 500; margin-bottom: 4px">${this.escapeHtml(item.name)}</div>
                <div style="color: #C82506; font-size: 12px">
                  ${item.reasons.map(r => `• ${this.escapeHtml(r)}`).join('<br>')}
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `
  }

  private renderFinalizedModal(): string {
    const summary = generateMaterialSummary(this.schemes, this.executionOrders)
    const readySchemes = summary.readySchemes
    const hoursDiff = summary.totalActualHours - summary.totalEstimatedHours
    const hoursDiffText = hoursDiff > 0
      ? `<span style="color:#C82506">（实际超支 ${hoursDiff.toFixed(1)}h）</span>`
      : hoursDiff < 0
        ? `<span style="color:#00A86B">（实际节省 ${Math.abs(hoursDiff).toFixed(1)}h）</span>`
        : ''

    const categoryLabels: Record<string, string> = {
      pending_execution: '⏳ 试制未完成',
      has_rework: '🔴 验证未通过',
      no_completed: '📋 无试制记录',
      readiness_failed: '⚠ 方案不达标'
    }

    const excludedByCategory = new Map<string, typeof summary.excludedSchemes>()
    summary.excludedSchemes.forEach(item => {
      if (!excludedByCategory.has(item.category)) excludedByCategory.set(item.category, [])
      excludedByCategory.get(item.category)!.push(item)
    })

    return `
      <div class="finalized-overlay" id="finalized-overlay">
        <div class="finalized-modal">
          <div class="finalized-header">
            <div class="finalized-title">定稿备料单</div>
            <div style="display:flex; gap:8px">
              <button class="btn btn-sm" id="btn-print">打印</button>
              <button class="btn btn-sm" id="btn-close-finalized">关闭</button>
            </div>
          </div>
          <div class="finalized-body">
            <div class="print-only" style="text-align:center; margin-bottom:20px">
              <h1 style="font-size:24px; margin-bottom:8px">非遗漆艺盒纹样定稿备料单</h1>
              <p style="color:#666">生成时间：${new Date().toLocaleString('zh-CN')}</p>
              <p style="color:#999; font-size:12px">仅包含已定稿且试制验证通过的方案</p>
            </div>

            <div class="finalized-section">
              <div class="finalized-section-title">📊 概览</div>
              <div style="display:grid; grid-template-columns: repeat(5, 1fr); gap:12px; font-size:13px">
                <div style="background:var(--bg); padding:12px; border-radius:6px; text-align:center">
                  <div style="font-size:20px; font-weight:700">${summary.finalizedTotal}</div>
                  <div style="font-size:12px; color:var(--text-light)">已定稿总数</div>
                </div>
                <div style="background:#F0FFF4; padding:12px; border-radius:6px; text-align:center; border:1px solid #B8E6C8">
                  <div style="font-size:20px; font-weight:700; color:#00A86B">${summary.totalSchemes}</div>
                  <div style="font-size:12px; color:var(--text-light)">可备料方案</div>
                </div>
                <div style="background:#FFF5F5; padding:12px; border-radius:6px; text-align:center; border:1px solid #FFD6D6">
                  <div style="font-size:20px; font-weight:700; color:#C82506">${summary.excludedSchemes.length}</div>
                  <div style="font-size:12px; color:var(--text-light)">暂不可备料</div>
                </div>
                <div style="background:var(--bg); padding:12px; border-radius:6px; text-align:center">
                  <div style="font-size:20px; font-weight:700">${summary.totalEstimatedHours}h</div>
                  <div style="font-size:12px; color:var(--text-light)">预计工时</div>
                </div>
                <div style="background:var(--bg); padding:12px; border-radius:6px; text-align:center">
                  <div style="font-size:20px; font-weight:700">${summary.totalActualHours.toFixed(1)}h</div>
                  <div style="font-size:12px; color:var(--text-light)">实际工时</div>
                </div>
              </div>
              <div style="margin-top:8px; font-size:12px; color:var(--text-light)">
                涉及盒型：${summary.boxTypeSummary.length} 种 ${hoursDiffText}
              </div>
            </div>

            <div class="finalized-section">
              <div class="finalized-section-title">🎨 主色材料汇总</div>
              <div class="material-summary-grid">
                ${summary.mainColors.length > 0 ? summary.mainColors.map(m => {
                  const color = COLORS.find(c => c.name === m.color)
                  return `
                    <div class="material-card">
                      <div class="material-color" style="background:${color?.hex || '#ccc'}"></div>
                      <div class="material-info">
                        <div class="material-name">${m.color}</div>
                        <div class="material-count">${m.count} 个方案 · ${m.boxTypes.join('、')}</div>
                      </div>
                    </div>
                  `
                }).join('') : '<div style="color:var(--text-muted)">暂无可备料方案</div>'}
              </div>
            </div>

            <div class="finalized-section">
              <div class="finalized-section-title">🎨 辅色材料汇总</div>
              <div class="material-summary-grid">
                ${summary.secondaryColors.length > 0 ? summary.secondaryColors.map(m => {
                  const color = COLORS.find(c => c.name === m.color)
                  return `
                    <div class="material-card">
                      <div class="material-color" style="background:${color?.hex || '#ccc'}"></div>
                      <div class="material-info">
                        <div class="material-name">${m.color}</div>
                        <div class="material-count">${m.count} 个方案 · ${m.boxTypes.join('、')}</div>
                      </div>
                    </div>
                  `
                }).join('') : '<div style="color:var(--text-muted)">暂无可备料方案</div>'}
              </div>
            </div>

            <div class="finalized-section">
              <div class="finalized-section-title">✒️ 描线方式汇总</div>
              <div style="display:flex; gap:12px; flex-wrap:wrap">
                ${summary.lineMethods.length > 0 ? summary.lineMethods.map(m => `
                  <span style="padding:6px 14px; background:var(--bg); border-radius:20px; font-size:13px">
                    ${m.method}：<strong>${m.count}</strong> 个
                  </span>
                `).join('') : '<span style="color:var(--text-muted)">暂无可备料方案</span>'}
              </div>
            </div>

            <div class="finalized-section">
              <div class="finalized-section-title">📋 可备料方案明细（共 ${readySchemes.length} 个，均已通过试制验证）</div>
              <table class="finalized-table">
                <thead>
                  <tr>
                    <th>序号</th>
                    <th>方案名称</th>
                    <th>盒型</th>
                    <th>主色</th>
                    <th>辅色</th>
                    <th>描线</th>
                    <th>罩面</th>
                    <th>预计时长</th>
                    <th>实际工时</th>
                    <th>试制轮次</th>
                    <th>适合人群</th>
                  </tr>
                </thead>
                <tbody>
                  ${readySchemes.length > 0 ? readySchemes.map((s, i) => {
                    const info = summary.executionInfoMap.get(s.id)!
                    const actualH = info.actualHours || 0
                    const overtime = actualH > s.durationHours
                    return `
                    <tr>
                      <td>${i + 1}</td>
                      <td><strong>${this.escapeHtml(s.name)}</strong></td>
                      <td>${s.boxType}</td>
                      <td>${s.mainColor.name}</td>
                      <td>${s.secondaryColor.name}</td>
                      <td>${s.lineMethod}</td>
                      <td>${s.coatingCount ?? '-'}次</td>
                      <td>${s.durationHours}h</td>
                      <td style="${overtime ? 'color:#C82506; font-weight:600' : 'color:#00A86B'}">${actualH.toFixed(1)}h${overtime ? ' ⚠' : ''}</td>
                      <td>${info.totalRounds}轮${info.reworkCount > 0 ? `（返工${info.reworkCount}）` : ''}</td>
                      <td>${this.escapeHtml(s.targetAudience) || '-'}</td>
                    </tr>
                  `
                  }).join('') : `
                    <tr>
                      <td colspan="11" style="text-align:center; color:var(--text-muted); padding:20px">暂无可备料方案，请先完成试制验证</td>
                    </tr>
                  `}
                </tbody>
              </table>
            </div>

            ${summary.excludedSchemes.length > 0 ? `
              <div class="finalized-section" style="background: #FFF8F0; border: 1px solid #FFE0B8">
                <div class="finalized-section-title" style="color: #C82506">⚠ 暂不可备料的已定稿方案（${summary.excludedSchemes.length} 个）</div>
                ${Array.from(excludedByCategory.entries()).map(([category, items]) => `
                  <div style="margin-bottom:12px">
                    <div style="font-weight:600; font-size:13px; margin-bottom:6px; color:#C82506">
                      ${categoryLabels[category] || category}（${items.length} 个）
                    </div>
                    ${items.map(item => `
                      <div style="padding: 6px 0; border-bottom: 1px dashed #FFD6D6; font-size: 13px">
                        <div style="font-weight: 500; margin-bottom: 2px">${this.escapeHtml(item.name)}</div>
                        <div style="color: #C82506; font-size: 12px">
                          ${item.reasons.map(r => `• ${this.escapeHtml(r)}`).join('<br>')}
                        </div>
                      </div>
                    `).join('')}
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `
  }

  private renderImportModal(): string {
    const result = this.pendingImportResult
    if (!result) return ''

    const { issues, totalCount, successCount, rejectedCount, errorCount, warningCount, infoCount, schemes } = result

    const rejectedIssues = issues.filter(i => i.action === 'rejected')

    const severityIcon = (sev: string) => {
      if (sev === 'error') return '🔴'
      if (sev === 'warning') return '🟡'
      return '🔵'
    }

    const actionLabel = (action: string) => {
      switch (action) {
        case 'rejected': return '<span style="color:#C82506; font-weight:600">已拒绝</span>'
        case 'corrected': return '<span style="color:#E08B00">已自动修正</span>'
        case 'flagged': return '<span style="color:#1E5C91">已标记</span>'
        case 'discarded': return '<span style="color:#7B5EA7">已丢弃</span>'
        default: return action
      }
    }

    return `
      <div class="finalized-overlay" id="import-overlay">
        <div class="finalized-modal" style="max-width: 820px">
          <div class="finalized-header">
            <div class="finalized-title">📥 导入校验报告（API v1）</div>
            <button class="btn btn-sm" id="btn-close-import">关闭</button>
          </div>
          <div class="finalized-body" style="max-height: 70vh; overflow-y: auto">

            <div style="display:grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin-bottom: 20px">
              <div style="background:var(--bg); padding:12px; border-radius:6px; text-align:center">
                <div style="font-size:24px; font-weight:700">${totalCount}</div>
                <div style="font-size:12px; color:var(--text-light)">总条目</div>
              </div>
              <div style="background:#F0FFF4; padding:12px; border-radius:6px; text-align:center; border:1px solid #B8E6C8">
                <div style="font-size:24px; font-weight:700; color:#00A86B">${successCount}</div>
                <div style="font-size:12px; color:var(--text-light)">成功导入</div>
              </div>
              <div style="background:#FFF5F5; padding:12px; border-radius:6px; text-align:center; border:1px solid #FFD6D6">
                <div style="font-size:24px; font-weight:700; color:#C82506">${rejectedCount}</div>
                <div style="font-size:12px; color:var(--text-light)">已拒绝</div>
              </div>
              <div style="background:#FFFAF0; padding:12px; border-radius:6px; text-align:center; border:1px solid #FFE0B8">
                <div style="font-size:24px; font-weight:700; color:#E08B00">${errorCount + warningCount}</div>
                <div style="font-size:12px; color:var(--text-light)">问题项</div>
              </div>
              <div style="background:#F0F7FF; padding:12px; border-radius:6px; text-align:center; border:1px solid #B8D4F0">
                <div style="font-size:24px; font-weight:700; color:#1E5C91">${infoCount}</div>
                <div style="font-size:12px; color:var(--text-light)">提示项</div>
              </div>
            </div>

            ${rejectedCount > 0 ? `
              <div style="background:#FFF5F5; border:1px solid #FFD6D6; border-radius:6px; padding:12px; margin-bottom:16px">
                <div style="font-weight:600; color:#C82506; margin-bottom:8px">⛔ 已拒绝导入的条目（${rejectedCount} 个）</div>
                <div style="font-size:13px; color:var(--text-secondary)">
                  ${rejectedIssues.map(ri => `
                    <div style="padding:4px 0; border-bottom:1px dashed #FFE0E0">
                      第 ${ri.schemeIndex + 1} 项「${this.escapeHtml(ri.schemeName)}」：${this.escapeHtml(ri.message)}
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            ${schemes.length > 0 && schemes.some(s => s.importIssues && s.importIssues.some(i => i.severity === 'error' && i.action === 'flagged')) ? `
              <div style="background:#FFF5F5; border:1px solid #FFD6D6; border-radius:6px; padding:12px; margin-bottom:16px">
                <div style="font-weight:600; color:#C82506; margin-bottom:8px">🔴 导入后仍需处理的错误（影响定稿可信度）</div>
                <div style="font-size:13px; color:var(--text-secondary)">
                  ${schemes.filter(s => s.importIssues?.some(i => i.severity === 'error' && i.action === 'flagged')).map(s => {
                    const errs = s.importIssues!.filter(i => i.severity === 'error' && i.action === 'flagged')
                    return errs.map(e => `
                      <div style="padding:4px 0; border-bottom:1px dashed #FFE0E0">
                        「${this.escapeHtml(s.name)}」：${this.escapeHtml(e.message)}
                      </div>
                    `).join('')
                  }).join('')}
                </div>
              </div>
            ` : ''}

            ${issues.length > 0 ? `
              <div class="finalized-section">
                <div class="finalized-section-title">📋 完整问题清单（共 ${issues.length} 条）</div>
                <div style="display:flex; gap:16px; margin-bottom:12px; font-size:13px">
                  <span style="color:#C82506">🔴 错误 ${errorCount}</span>
                  <span style="color:#E08B00">🟡 警告 ${warningCount}</span>
                  <span style="color:#1E5C91">🔵 提示 ${infoCount}</span>
                </div>
                <div style="max-height: 300px; overflow-y: auto; border:1px solid var(--border-light); border-radius:6px">
                  <table style="width:100%; font-size:12px; border-collapse:collapse">
                    <thead style="position:sticky; top:0; background:var(--bg); z-index:1">
                      <tr>
                        <th style="padding:8px; text-align:left; border-bottom:1px solid var(--border); width:30px">#</th>
                        <th style="padding:8px; text-align:left; border-bottom:1px solid var(--border); width:60px">级别</th>
                        <th style="padding:8px; text-align:left; border-bottom:1px solid var(--border)">方案 / 问题</th>
                        <th style="padding:8px; text-align:left; border-bottom:1px solid var(--border); width:90px">处理</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${issues.map((issue, idx) => `
                        <tr style="border-bottom:1px solid var(--border-light)">
                          <td style="padding:6px 8px; color:var(--text-light)">${idx + 1}</td>
                          <td style="padding:6px 8px">${severityIcon(issue.severity)}</td>
                          <td style="padding:6px 8px">
                            <div style="font-weight:500; margin-bottom:2px">
                              第${issue.schemeIndex + 1}项「${this.escapeHtml(issue.schemeName)}」
                              ${issue.field !== '_root' && issue.field !== '_schema' ? `<span style="color:var(--text-light); font-weight:normal; font-size:11px">[${issue.field}]</span>` : ''}
                            </div>
                            <div style="color:var(--text-secondary)">${this.escapeHtml(issue.message)}</div>
                            ${issue.originalValue ? `<div style="color:var(--text-muted); font-size:11px; margin-top:2px">原值: ${this.escapeHtml(issue.originalValue)}${issue.correctedValue ? ` → 修正为: ${this.escapeHtml(issue.correctedValue)}` : ''}</div>` : ''}
                          </td>
                          <td style="padding:6px 8px; font-size:11px">${actionLabel(issue.action)}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            ` : ''}

            <div style="margin-top:16px; padding:12px; background:var(--bg); border-radius:6px; font-size:13px; color:var(--text-secondary)">
              <strong>说明：</strong>
              导入后，带有错误标记的方案会在复核台和方案库中持续显示问题提醒，直到修正完毕。
              已定稿但缺少摘要的方案需重新生成摘要；罩面次数为0的方案无法定稿；重复ID的条目已被拒绝。
            </div>

          </div>
          <div style="padding:12px 20px; border-top:1px solid var(--border-light); display:flex; justify-content:space-between; align-items:center">
            <div style="font-size:13px; color:var(--text-light)">
              将导入 <strong style="color:#00A86B">${successCount}</strong> 个有效方案
              ${this.schemes.length > 0 ? `（当前已有 ${this.schemes.length} 个方案）` : ''}
            </div>
            <div style="display:flex; gap:8px">
              <button class="btn btn-sm" id="btn-import-cancel">取消导入</button>
              ${this.schemes.length > 0 ? `
                <button class="btn btn-sm" id="btn-import-replace" style="border-color:#E8B0B0; color:#C82506">替换现有数据</button>
                <button class="btn btn-sm btn-primary" id="btn-import-merge">合并到当前数据</button>
              ` : `
                <button class="btn btn-sm btn-primary" id="btn-import-confirm">确认导入</button>
              `}
            </div>
          </div>
        </div>
      </div>
    `
  }

  private renderExecutionView(): string {
    const filtered = this.getFilteredExecutionOrders()
    const filteredIds = new Set(filtered.map(e => e.id))

    if (this.selectedExecutionId !== null) {
      if (!filteredIds.has(this.selectedExecutionId) && filtered.length > 0) {
        this.selectedExecutionId = filtered[0].id
      } else if (!filteredIds.has(this.selectedExecutionId)) {
        this.selectedExecutionId = null
      }
    } else if (filtered.length > 0) {
      this.selectedExecutionId = filtered[0].id
    }

    const selectedExecution = this.getSelectedExecution()

    const visibleOrders = this.executionOrders.filter(e => !e.archived || this.executionFilters.showArchived)
    const pendingCount = visibleOrders.filter(e => e.status === '待执行').length
    const inProgressCount = visibleOrders.filter(e => e.status === '执行中').length
    const completedCount = visibleOrders.filter(e => e.status === '已完成').length
    const reworkCount = visibleOrders.filter(e => e.status === '需返工').length

    const quadrants: { key: 'all' | ExecutionStatus; label: string; icon: string; count: number; color: string }[] = [
      { key: 'all', label: '全部', icon: '📋', count: visibleOrders.length, color: '#6C757D' },
      { key: '待执行', label: '待执行', icon: '⏳', count: pendingCount, color: EXECUTION_STATUS_COLOR_MAP['待执行'] },
      { key: '执行中', label: '执行中', icon: '🔄', count: inProgressCount, color: EXECUTION_STATUS_COLOR_MAP['执行中'] },
      { key: '已完成', label: '已完成', icon: '✅', count: completedCount, color: EXECUTION_STATUS_COLOR_MAP['已完成'] },
      { key: '需返工', label: '需返工', icon: '⚠️', count: reworkCount, color: EXECUTION_STATUS_COLOR_MAP['需返工'] }
    ]

    return `
      <div class="main-content execution-main">
        <aside class="sidebar execution-sidebar">
          <div class="filter-section">
            <div class="filter-title">🔧 试制任务筛选</div>

            <div class="execution-quadrants">
              ${quadrants.map(q => `
                <button class="execution-quadrant-btn ${this.executionQuadrant === q.key ? 'active' : ''}"
                        data-exec-quadrant="${q.key}"
                        style="--quadrant-color: ${q.color}">
                  <span class="exec-quad-icon">${q.icon}</span>
                  <span class="exec-quad-label">${q.label}</span>
                  <span class="exec-quad-count">${q.count}</span>
                </button>
              `).join('')}
            </div>

            <div style="height:1px; background:var(--border); margin:12px 0"></div>

            <div class="filter-row">
              <label>盒型</label>
              <select id="exec-filter-boxType">
                <option value="">全部盒型</option>
                ${BOX_TYPES.map(bt => `<option value="${bt}" ${this.executionFilters.boxType === bt ? 'selected' : ''}>${bt}</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>风险等级</label>
              <select id="exec-filter-riskLevel">
                <option value="">全部等级</option>
                ${RISK_LEVELS.map(r => `<option value="${r}" ${this.executionFilters.riskLevel === r ? 'selected' : ''}>${r}风险</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>执行状态</label>
              <select id="exec-filter-status">
                <option value="">全部状态</option>
                ${EXECUTION_STATUSES.map(s => `<option value="${s}" ${this.executionFilters.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>

            <div class="filter-row">
              <label>执行人</label>
              <input type="text" id="exec-filter-executor" placeholder="输入执行人姓名" value="${this.escapeHtml(this.executionFilters.executor)}">
            </div>

            <div class="filter-row" style="margin-top:8px">
              <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-weight:normal">
                <input type="checkbox" id="exec-filter-archived" ${this.executionFilters.showArchived ? 'checked' : ''}>
                显示已归档历史任务
              </label>
            </div>
          </div>

          <div class="list-header">
            <div class="list-title">试制任务列表</div>
            <div class="list-count">${filtered.length} 项</div>
          </div>

          <div class="list-container" id="execution-list">
            ${filtered.length === 0 ? `
              <div class="empty-state">
                <div class="empty-state-icon">📋</div>
                <div>暂无试制任务</div>
                <div style="font-size:12px; color:var(--text-muted); margin-top:4px">从纹样方案中一键生成试制任务</div>
              </div>
            ` : filtered.map(order => this.renderExecutionCard(order)).join('')}
          </div>
        </aside>

        <main class="detail-panel execution-detail-panel">
          ${selectedExecution ? this.renderExecutionDetail(selectedExecution) : `
            <div class="empty-state">
              <div class="empty-state-icon">🔧</div>
              <div>请选择一个试制任务查看详情</div>
              <div style="font-size:12px; color:var(--text-muted); margin-top:4px">或从工艺复核列表中生成新的试制任务</div>
            </div>
          `}
        </main>
      </div>
    `
  }

  private renderExecutionCard(order: ExecutionOrder): string {
    const isSelected = this.selectedExecutionId === order.id
    const hasMissingInfo = order.missingInfo.length > 0
    const hasAdjustReasons = order.adjustmentReasons.length > 0
    const recentProgress = order.adjustmentProgress.length > 0 ? order.adjustmentProgress[order.adjustmentProgress.length - 1] : null
    const roundLabel = order.round && order.round > 1 ? `第${order.round}轮` : ''

    return `
      <div class="execution-item ${isSelected ? 'selected' : ''} ${order.status === '执行中' ? 'status-in-progress' : ''} ${order.archived ? 'archived' : ''}"
           data-exec-id="${order.id}" style="${order.archived ? 'opacity:0.6; border-left:3px solid #999' : ''}">
        <div class="execution-item-header">
          <div class="execution-item-name">
            <span>${this.escapeHtml(order.schemeName)}</span>
            ${roundLabel ? `<span style="font-size:11px; color:var(--text-light); background:var(--bg); padding:1px 6px; border-radius:3px; margin-left:6px">${roundLabel}</span>` : ''}
            ${order.archived ? '<span style="font-size:11px; color:#999; background:#f0f0f0; padding:1px 6px; border-radius:3px; margin-left:4px">已归档</span>' : ''}
          </div>
          <span class="scheme-status" style="background:${EXECUTION_STATUS_COLOR_MAP[order.status]}">${order.status}</span>
        </div>

        <div class="execution-item-meta">
          <span>📦 ${order.boxType}</span>
          <span class="scheme-colors">
            <span class="color-swatch color-swatch-sm" style="background:${order.mainColor.hex}" title="${order.mainColor.name}"></span>
            <span style="color:var(--text-muted)">+</span>
            <span class="color-swatch color-swatch-sm" style="background:${order.secondaryColor.hex}" title="${order.secondaryColor.name}"></span>
          </span>
          <span class="wb-risk-badge" style="background:${RISK_COLOR_MAP[order.riskLevel]}22; color:${RISK_COLOR_MAP[order.riskLevel]}">${order.riskLevel}风险</span>
        </div>

        <div class="execution-item-info">
          <span>⏱ 预计 ${order.durationHours}h</span>
          ${order.totalActualHours > 0 ? `<span style="color:${order.totalActualHours > order.durationHours ? '#C82506' : '#00A86B'}">实际 ${order.totalActualHours}h</span>` : ''}
          ${order.currentExecutor ? `<span>👤 ${this.escapeHtml(order.currentExecutor)}</span>` : ''}
        </div>

        ${hasMissingInfo ? `
          <div class="execution-missing-info">
            <span>⚠ ${order.missingInfo.length} 项缺失信息</span>
          </div>
        ` : ''}

        ${hasAdjustReasons ? `
          <div class="execution-adjust-reason">
            <span style="color:#C82506">调整原因：${this.escapeHtml(order.adjustmentReasons[order.adjustmentReasons.length - 1].content.substring(0, 30))}${order.adjustmentReasons[order.adjustmentReasons.length - 1].content.length > 30 ? '...' : ''}</span>
          </div>
        ` : ''}

        ${recentProgress ? `
          <div class="execution-recent-progress">
            <span style="color:#FFB61E">📌 ${this.escapeHtml(recentProgress.operator)}：${this.escapeHtml(recentProgress.content.substring(0, 30))}${recentProgress.content.length > 30 ? '...' : ''}</span>
          </div>
        ` : ''}
      </div>
    `
  }

  private renderExecutionDetail(order: ExecutionOrder): string {
    const canStart = order.status === '待执行' || order.status === '需返工'
    const canRecordResult = order.status === '执行中'
    const scheme = this.schemes.find(s => s.id === order.schemeId)

    return `
      <div class="execution-detail-body scroll-thin" style="flex:1; overflow-y:auto; padding:20px 24px">
        ${this.renderExecutionHeader(order, scheme)}
        ${this.renderExecutionReadiness(order)}
        ${this.renderExecutionBasicInfo(order)}
        ${this.renderExecutionActions(order, canStart, canRecordResult)}
        ${this.renderExecutionTestRecords(order)}
        ${this.renderExecutionAdjustmentPanel(order)}
        ${this.renderExecutionSteps(order)}
      </div>
    `
  }

  private renderExecutionHeader(order: ExecutionOrder, scheme: PatternScheme | undefined): string {
    return `
      <div class="detail-section execution-header-section">
        <div class="detail-header" style="padding:0; background:transparent; border:none; margin-bottom:12px">
          <div class="detail-title">
            <span style="font-size:20px">${this.escapeHtml(order.schemeName)}</span>
            <span class="scheme-status" style="background:${EXECUTION_STATUS_COLOR_MAP[order.status]}; font-size:13px; padding:5px 14px">${order.status}</span>
            <span class="wb-risk-badge" style="background:${RISK_COLOR_MAP[order.riskLevel]}22; color:${RISK_COLOR_MAP[order.riskLevel]}; font-size:12px; padding:4px 10px">${order.riskLevel}风险</span>
          </div>
          <div class="detail-actions">
            ${scheme ? `<button class="btn btn-sm" id="exec-btn-view-scheme">查看方案</button>` : ''}
            <button class="btn btn-sm" id="exec-btn-create-from-scheme" style="display:${scheme && (scheme.status === '待试配' || scheme.status === '需调整') ? 'inline-flex' : 'none'}">
              从方案重新生成任务
            </button>
          </div>
        </div>
        <div style="display:flex; gap:24px; flex-wrap:wrap; font-size:13px; color:var(--text-light)">
          <span>📦 创建时间：${this.formatTimestamp(order.createdAt)}</span>
          ${order.startedAt ? `<span>▶ 开始时间：${this.formatTimestamp(order.startedAt)}</span>` : ''}
          ${order.completedAt ? `<span>✅ 完成时间：${this.formatTimestamp(order.completedAt)}</span>` : ''}
          ${order.currentExecutor ? `<span>👤 当前执行人：${this.escapeHtml(order.currentExecutor)}</span>` : ''}
          <span>⏱ 预计工时：<strong>${order.durationHours} 小时</strong></span>
          ${order.totalActualHours > 0 ? `<span style="color:${order.totalActualHours > order.durationHours ? '#C82506' : '#00A86B'}">⌛ 累计实际：<strong>${order.totalActualHours} 小时</strong></span>` : ''}
        </div>
      </div>
    `
  }

  private renderExecutionReadiness(order: ExecutionOrder): string {
    const hasMissing = order.missingInfo.length > 0
    const hasAdjust = order.adjustmentReasons.length > 0

    if (!hasMissing && !hasAdjust) return ''

    return `
      <div class="detail-section execution-readiness-section" style="background:${hasMissing ? '#FFF5F5' : '#FFF9F0'}; border:1px solid ${hasMissing ? '#FFD6D6' : '#FFE4B8'}">
        <div class="detail-section-title" style="color:${hasMissing ? '#C82506' : '#B8860B'}; border-bottom-color:${hasMissing ? '#FFD6D6' : '#FFE4B8'}">
          <span>${hasMissing ? '⚠️ 可执行性检查' : '📋 调整原因'}</span>
          <span style="font-size:12px; font-weight:normal">
            ${hasMissing ? `${order.missingInfo.length} 项缺失信息` : `${order.adjustmentReasons.length} 项待处理原因`}
          </span>
        </div>

        ${hasMissing ? `
          <div style="margin-bottom:12px">
            <div style="font-size:12px; color:var(--text-light); margin-bottom:6px">缺失信息提示：</div>
            ${order.missingInfo.map(info => `
              <div style="background:#fff; padding:8px 12px; border-radius:4px; font-size:13px; margin-bottom:6px; border-left:3px solid #C82506">
                ${this.escapeHtml(info)}
              </div>
            `).join('')}
            <div style="font-size:12px; color:#C82506; margin-top:8px">请先在「纹样试配库」中补全以上信息后再开始执行</div>
          </div>
        ` : ''}

        ${hasAdjust ? `
          <div>
            <div style="font-size:12px; color:var(--text-light); margin-bottom:6px">调整原因：</div>
            ${order.adjustmentReasons.map((reason, idx) => `
              <div style="background:#fff; padding:8px 12px; border-radius:4px; font-size:13px; margin-bottom:6px; border-left:3px solid #FFB61E">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px">
                  <span style="white-space:pre-wrap">${this.escapeHtml(reason.content)}</span>
                  <span style="font-size:11px; color:var(--text-light); flex-shrink:0">${this.formatTimestamp(reason.createdAt)}</span>
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `
  }

  private renderExecutionBasicInfo(order: ExecutionOrder): string {
    return `
      <div class="detail-section">
        <div class="detail-section-title">📋 工艺参数</div>
        <div class="detail-grid">
          <div class="detail-field">
            <label>盒型</label>
            <div class="field-value">${order.boxType}</div>
          </div>
          <div class="detail-field">
            <label>描线方式</label>
            <div class="field-value">${order.lineMethod}</div>
          </div>
          <div class="detail-field">
            <label>罩面次数</label>
            <div class="field-value" style="color:${order.coatingCount === null ? '#C82506' : 'inherit'}">
              ${order.coatingCount !== null ? `${order.coatingCount} 次` : '未填写'}
            </div>
          </div>
          <div class="detail-field">
            <label>适合人群</label>
            <div class="field-value">${this.escapeHtml(order.targetAudience) || '未填写'}</div>
          </div>
          <div class="detail-field">
            <label>主色</label>
            <div class="color-selector">
              <span class="color-swatch" style="background:${order.mainColor.hex}; width:24px; height:24px"></span>
              <span>${order.mainColor.name} (${order.mainColor.hex})</span>
            </div>
          </div>
          <div class="detail-field">
            <label>辅色</label>
            <div class="color-selector">
              <span class="color-swatch" style="background:${order.secondaryColor.hex}; width:24px; height:24px"></span>
              <span>${order.secondaryColor.name} (${order.secondaryColor.hex})</span>
            </div>
          </div>
        </div>

        ${order.colorDescription ? `
          <div style="margin-top:16px">
            <label style="font-size:12px; color:var(--text-light); display:block; margin-bottom:4px">配色说明</label>
            <div class="wb-text-content">${this.escapeHtml(order.colorDescription)}</div>
          </div>
        ` : ''}

        ${order.operationReminder ? `
          <div style="margin-top:12px">
            <label style="font-size:12px; color:var(--text-light); display:block; margin-bottom:4px">操作提醒</label>
            <div class="wb-text-content" style="background:#FFF9F0; border-color:#FFE4B8; color:#B8860B">${this.escapeHtml(order.operationReminder)}</div>
          </div>
        ` : ''}
      </div>
    `
  }

  private renderExecutionActions(order: ExecutionOrder, canStart: boolean, canRecordResult: boolean): string {
    return `
      <div class="detail-section">
        <div class="detail-section-title">
          <span>⚡ 执行操作</span>
          <span style="font-size:12px; color:var(--text-light); font-weight:normal">
            ${order.status === '待执行' ? '待开始执行' : order.status === '执行中' ? '执行进行中' : order.status === '需返工' ? '待返工处理' : '已完成'}
          </span>
        </div>

        ${canStart ? `
          <div style="background:#F0F8FF; padding:16px; border-radius:6px; border:1px solid #B8D4E8">
            <div style="font-size:14px; font-weight:500; margin-bottom:12px; color:#2A5C91">开始执行</div>
            <div style="display:grid; grid-template-columns: 1fr auto; gap:10px; align-items:end">
              <div>
                <label style="font-size:12px; color:var(--text-light); margin-bottom:4px; display:block">执行人姓名</label>
                <input type="text" id="exec-start-executor" placeholder="请输入执行人姓名" style="width:100%; padding:8px 12px; border:1px solid var(--border); border-radius:4px; font-size:13px">
              </div>
              <button class="btn btn-primary" id="exec-btn-start">▶ 开始执行</button>
            </div>
          </div>
        ` : ''}

        ${canRecordResult ? `
          <div style="background:#FFF9F0; padding:16px; border-radius:6px; border:1px solid #FFE4B8; margin-top:12px">
            <div style="font-size:14px; font-weight:500; margin-bottom:12px; color:#B8860B">记录本次试配结果</div>
            <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px; margin-bottom:10px">
              <div>
                <label style="font-size:12px; color:var(--text-light); margin-bottom:4px; display:block">试配结果 <span style="color:var(--primary)">*</span></label>
                <select id="exec-test-result" style="width:100%; padding:8px 12px; border:1px solid var(--border); border-radius:4px; font-size:13px">
                  ${TEST_RESULTS.map(r => `<option value="${r}" style="color:${TEST_RESULT_COLOR_MAP[r]}">${r}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="font-size:12px; color:var(--text-light); margin-bottom:4px; display:block">执行人 <span style="color:var(--primary)">*</span></label>
                <input type="text" id="exec-test-executor" placeholder="请输入执行人姓名" value="${this.escapeHtml(order.currentExecutor || '')}" style="width:100%; padding:8px 12px; border:1px solid var(--border); border-radius:4px; font-size:13px">
              </div>
            </div>
            <div style="display:grid; grid-template-columns: 1fr; gap:10px; margin-bottom:10px">
              <div>
                <label style="font-size:12px; color:var(--text-light); margin-bottom:4px; display:block">实际耗时（小时）</label>
                <input type="number" id="exec-test-hours" placeholder="如：4.5" step="0.5" min="0" style="width:100%; padding:8px 12px; border:1px solid var(--border); border-radius:4px; font-size:13px">
              </div>
            </div>
            <div style="margin-bottom:10px">
              <label style="font-size:12px; color:var(--text-light); margin-bottom:4px; display:block">问题备注</label>
              <textarea id="exec-test-issues" rows="2" placeholder="记录本次试配过程中遇到的问题..." style="width:100%; padding:8px 12px; border:1px solid var(--border); border-radius:4px; font-size:13px; resize:vertical; font-family:inherit"></textarea>
            </div>
            <div style="margin-bottom:12px">
              <label style="font-size:12px; color:var(--text-light); margin-bottom:4px; display:block">后续处理建议 <span style="color:#B8860B">（结果为"需调整"时必填）</span></label>
              <textarea id="exec-test-suggestions" rows="2" placeholder="填写后续改进或处理的建议..." style="width:100%; padding:8px 12px; border:1px solid var(--border); border-radius:4px; font-size:13px; resize:vertical; font-family:inherit"></textarea>
            </div>
            <button class="btn btn-primary" id="exec-btn-submit-test" style="width:100%">📝 提交试配结果</button>
          </div>
        ` : ''}

        ${order.status === '已完成' ? `
          <div style="background:#F0FFF7; padding:16px; border-radius:6px; border:1px solid #B8E6C8; text-align:center">
            <div style="font-size:32px; margin-bottom:8px">✅</div>
            <div style="font-size:15px; font-weight:600; color:#00A86B; margin-bottom:4px">试配已完成</div>
            <div style="font-size:12px; color:var(--text-light)">方案已通过试配验证，可进入评审/定稿流程</div>
          </div>
        ` : ''}
      </div>
    `
  }

  private renderExecutionTestRecords(order: ExecutionOrder): string {
    const records = [...order.testRecords].sort((a, b) => b.timestamp - a.timestamp)

    return `
      <div class="detail-section">
        <div class="detail-section-title">
          <span>📊 试配记录</span>
          <span style="font-size:12px; color:var(--text-light); font-weight:normal">共 ${records.length} 次</span>
        </div>

        ${records.length === 0 ? `
          <div style="padding:20px; text-align:center; color:var(--text-muted); font-size:13px; background:var(--bg); border-radius:6px">
            暂无试配记录
          </div>
        ` : records.map(record => `
          <div style="padding:12px 0; border-bottom:1px dashed var(--border); ${records.indexOf(record) === records.length - 1 ? 'border-bottom:none' : ''}">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap">
              <span class="review-conclusion-badge ${record.result === '通过' ? 'pass' : record.result === '需调整' ? 'adjust' : 'pending'}" style="border:none; padding:4px 12px; background:${TEST_RESULT_COLOR_MAP[record.result]}15; color:${TEST_RESULT_COLOR_MAP[record.result]}">
                ${record.result}
              </span>
              <span style="font-weight:500; font-size:13px">${this.escapeHtml(record.executor)}</span>
              <span style="color:var(--text-light); font-size:12px">${this.formatTimestamp(record.timestamp)}</span>
              ${record.actualHours !== null ? `<span style="font-size:12px; color:var(--text-muted)">⏱ ${record.actualHours} 小时</span>` : ''}
            </div>
            ${record.issues ? `
              <div style="font-size:13px; margin-bottom:6px">
                <span style="color:var(--text-light)">问题备注：</span>
                <span style="white-space:pre-wrap">${this.escapeHtml(record.issues)}</span>
              </div>
            ` : ''}
            ${record.suggestions ? `
              <div style="font-size:13px; background:var(--bg); padding:8px 12px; border-radius:4px; border-left:3px solid #FFB61E">
                <span style="color:#B8860B; font-weight:500">处理建议：</span>
                <span style="white-space:pre-wrap">${this.escapeHtml(record.suggestions)}</span>
              </div>
            ` : ''}
            <div style="font-size:11px; color:var(--text-muted); margin-top:6px">
              状态变化：${record.statusBefore} → ${record.statusAfter}
            </div>
          </div>
        `).join('')}
      </div>
    `
  }

  private renderExecutionAdjustmentPanel(order: ExecutionOrder): string {
    const progressList = [...order.adjustmentProgress].sort((a, b) => b.timestamp - a.timestamp)
    const showProgressForm = order.status === '执行中' || order.status === '需返工'

    return `
      <div class="detail-section">
        <div class="detail-section-title">
          <span>📌 处理进展</span>
          <span style="font-size:12px; color:var(--text-light); font-weight:normal">共 ${progressList.length} 条记录</span>
        </div>

        ${progressList.length > 0 ? `
          <div style="margin-bottom:${showProgressForm ? '16px' : '0'}">
            ${progressList.map(p => `
              <div style="background:var(--bg); padding:10px 14px; border-radius:4px; font-size:13px; margin-bottom:6px; border-left:3px solid #FFB61E">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px">
                  <span style="font-weight:500">${this.escapeHtml(p.operator)}</span>
                  <span style="font-size:11px; color:var(--text-light)">${this.formatTimestamp(p.timestamp)}</span>
                </div>
                <div style="color:var(--text-secondary); white-space:pre-wrap">${this.escapeHtml(p.content)}</div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${showProgressForm ? `
          <div style="background:var(--bg); padding:14px; border-radius:6px">
            <div style="font-size:13px; font-weight:500; margin-bottom:10px">添加处理进展</div>
            <div style="display:grid; grid-template-columns: 1fr; gap:10px; margin-bottom:10px">
              <div>
                <label style="font-size:12px; color:var(--text-light); margin-bottom:4px; display:block">处理人 <span style="color:var(--primary)">*</span></label>
                <input type="text" id="exec-progress-operator" placeholder="请输入处理人姓名" style="width:100%; padding:7px 10px; border:1px solid var(--border); border-radius:4px; font-size:13px">
              </div>
            </div>
            <div style="margin-bottom:10px">
              <label style="font-size:12px; color:var(--text-light); margin-bottom:4px; display:block">进展说明 <span style="color:var(--primary)">*</span></label>
              <textarea id="exec-progress-content" rows="2" placeholder="请描述当前处理进展..." style="width:100%; padding:7px 10px; border:1px solid var(--border); border-radius:4px; font-size:13px; resize:vertical; font-family:inherit"></textarea>
            </div>
            <button class="btn btn-sm" id="exec-btn-add-progress" style="background:#FFB61E; color:#fff; border-color:#FFB61E; width:100%">+ 添加处理进展</button>
          </div>
        ` : ''}
      </div>
    `
  }

  private renderExecutionSteps(order: ExecutionOrder): string {
    return `
      <div class="detail-section">
        <div class="detail-section-title">
          <span>📝 工艺步骤</span>
          <span style="font-size:12px; color:var(--text-light); font-weight:normal">共 ${order.stepNotes.length} 步</span>
        </div>

        <ul class="wb-steps-list">
          ${order.stepNotes.map((step, idx) => `
            <li class="wb-step-item" style="${idx === order.stepNotes.length - 1 ? 'border-bottom:none' : ''}">
              <div class="wb-step-number">${step.step}</div>
              <div class="wb-step-content">
                <div class="wb-step-title">${this.escapeHtml(step.title)}</div>
                ${step.note ? `<div class="wb-step-note">${this.escapeHtml(step.note)}</div>` : ''}
              </div>
            </li>
          `).join('')}
        </ul>
      </div>
    `
  }

  private bindEvents(): void {
    document.getElementById('btn-view-manager')?.addEventListener('click', () => {
      this.currentView = 'manager'
      this.render()
    })
    document.getElementById('btn-view-workbench')?.addEventListener('click', () => {
      this.currentView = 'workbench'
      this.render()
    })

    document.getElementById('btn-new')?.addEventListener('click', () => this.createNewScheme())
    document.getElementById('btn-export')?.addEventListener('click', () => exportToJson(this.schemes))
    document.getElementById('btn-import')?.addEventListener('click', () => {
      document.getElementById('file-input')?.click()
    })
    document.getElementById('file-input')?.addEventListener('change', async (e) => {
      const target = e.target as HTMLInputElement
      const file = target.files?.[0]
      if (file) {
        try {
          const result = await importFromJson(file, this.schemes)
          this.pendingImportResult = result
          this.showImportModal = true
          this.render()
        } catch (err) {
          alert((err as Error).message)
        } finally {
          target.value = ''
        }
      }
    })
    document.getElementById('btn-close-import')?.addEventListener('click', () => {
      this.showImportModal = false
      this.pendingImportResult = null
      this.render()
    })
    document.getElementById('import-overlay')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'import-overlay') {
        this.showImportModal = false
        this.pendingImportResult = null
        this.render()
      }
    })
    document.getElementById('btn-import-cancel')?.addEventListener('click', () => {
      this.showImportModal = false
      this.pendingImportResult = null
      this.render()
    })
    document.getElementById('btn-import-merge')?.addEventListener('click', () => {
      this.applyImport(true)
    })
    document.getElementById('btn-import-replace')?.addEventListener('click', () => {
      this.applyImport(false)
    })
    document.getElementById('btn-import-confirm')?.addEventListener('click', () => {
      this.applyImport(true)
    })
    document.getElementById('btn-finalized')?.addEventListener('click', () => {
      this.showFinalizedModal = true
      this.render()
    })
    document.getElementById('btn-close-finalized')?.addEventListener('click', () => {
      this.showFinalizedModal = false
      this.render()
    })
    document.getElementById('finalized-overlay')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'finalized-overlay') {
        this.showFinalizedModal = false
        this.render()
      }
    })
    document.getElementById('btn-print')?.addEventListener('click', () => {
      window.print()
    })

    this.bindManagerEvents()
    this.bindWorkbenchEvents()
  }

  private bindManagerEvents(): void {
    if (this.currentView !== 'manager') return

    document.getElementById('filter-boxType')?.addEventListener('change', (e) => {
      this.filters.boxType = (e.target as HTMLSelectElement).value
      this.render()
    })
    document.getElementById('filter-mainColor')?.addEventListener('change', (e) => {
      this.filters.mainColor = (e.target as HTMLSelectElement).value
      this.render()
    })
    document.getElementById('filter-status')?.addEventListener('change', (e) => {
      this.filters.status = (e.target as HTMLSelectElement).value as SchemeStatus | ''
      this.render()
    })
    document.getElementById('filter-riskLevel')?.addEventListener('change', (e) => {
      this.filters.riskLevel = (e.target as HTMLSelectElement).value as RiskLevel | ''
      this.render()
    })
    document.getElementById('filter-minDuration')?.addEventListener('input', (e) => {
      const val = (e.target as HTMLInputElement).value
      this.filters.minDuration = val === '' ? null : parseFloat(val)
      this.render()
    })
    document.getElementById('filter-maxDuration')?.addEventListener('input', (e) => {
      const val = (e.target as HTMLInputElement).value
      this.filters.maxDuration = val === '' ? null : parseFloat(val)
      this.render()
    })
    document.getElementById('filter-batchMode')?.addEventListener('change', (e) => {
      this.batchMode = (e.target as HTMLInputElement).checked
      if (!this.batchMode) {
        this.selectedIds.clear()
      }
      this.render()
    })

    document.querySelectorAll('.scheme-item').forEach(item => {
      item.addEventListener('click', (e) => {
        const target = e.target as HTMLElement
        if (target.classList.contains('scheme-item-checkbox')) return
        const id = item.getAttribute('data-id')!
        if (this.batchMode) {
          if (this.selectedIds.has(id)) {
            this.selectedIds.delete(id)
          } else {
            this.selectedIds.add(id)
          }
          this.render()
        } else {
          this.selectedId = id
          this.render()
        }
      })
    })

    document.querySelectorAll<HTMLInputElement>('.scheme-item-checkbox').forEach(cb => {
      cb.addEventListener('change', (e) => {
        e.stopPropagation()
        const id = cb.getAttribute('data-id')!
        if (cb.checked) {
          this.selectedIds.add(id)
        } else {
          this.selectedIds.delete(id)
        }
        this.render()
      })
    })

    document.getElementById('select-all')?.addEventListener('change', () => {
      this.toggleSelectAll()
    })

    document.querySelectorAll('[data-batch-status]').forEach(btn => {
      btn.addEventListener('click', () => {
        const status = btn.getAttribute('data-batch-status') as SchemeStatus
        this.batchUpdateStatus(status)
      })
    })

    if (this.selectedId) {
      document.getElementById('btn-duplicate')?.addEventListener('click', () => {
        this.duplicateScheme(this.selectedId!)
      })
      document.getElementById('btn-delete')?.addEventListener('click', () => {
        this.deleteScheme(this.selectedId!)
      })

      document.getElementById('detail-name')?.addEventListener('change', (e) => {
        this.updateScheme(this.selectedId!, { name: (e.target as HTMLInputElement).value })
      })
      document.getElementById('detail-boxType')?.addEventListener('change', (e) => {
        this.updateScheme(this.selectedId!, { boxType: (e.target as HTMLSelectElement).value })
      })
      document.getElementById('detail-lineMethod')?.addEventListener('change', (e) => {
        this.updateScheme(this.selectedId!, { lineMethod: (e.target as HTMLSelectElement).value as any })
      })
      document.getElementById('detail-coatingCount')?.addEventListener('change', (e) => {
        const val = (e.target as HTMLInputElement).value
        this.updateScheme(this.selectedId!, { coatingCount: val === '' ? null : parseInt(val) })
      })
      document.getElementById('detail-durationHours')?.addEventListener('change', (e) => {
        this.updateScheme(this.selectedId!, { durationHours: parseFloat((e.target as HTMLInputElement).value) || 0 })
      })
      document.getElementById('detail-targetAudience')?.addEventListener('change', (e) => {
        this.updateScheme(this.selectedId!, { targetAudience: (e.target as HTMLInputElement).value })
      })
      document.getElementById('detail-riskLevel')?.addEventListener('change', (e) => {
        this.updateScheme(this.selectedId!, { riskLevel: (e.target as HTMLSelectElement).value as RiskLevel })
      })
      document.getElementById('detail-status')?.addEventListener('change', (e) => {
        const status = (e.target as HTMLSelectElement).value as SchemeStatus
        if (!this.tryUpdateStatus(this.selectedId!, status)) {
          this.render()
        }
      })
      document.getElementById('detail-operationReminder')?.addEventListener('change', (e) => {
        this.updateScheme(this.selectedId!, { operationReminder: (e.target as HTMLTextAreaElement).value })
      })
      document.getElementById('detail-colorDescription')?.addEventListener('change', (e) => {
        this.updateScheme(this.selectedId!, { colorDescription: (e.target as HTMLTextAreaElement).value })
      })

      document.querySelectorAll('[data-color-target]').forEach(opt => {
        opt.addEventListener('click', () => {
          const target = opt.getAttribute('data-color-target') as 'main' | 'secondary'
          const name = opt.getAttribute('data-color-name')!
          const hex = opt.getAttribute('data-color-hex')!
          const colorInfo: ColorInfo = { name, hex }
          if (target === 'main') {
            this.updateScheme(this.selectedId!, { mainColor: colorInfo })
          } else {
            this.updateScheme(this.selectedId!, { secondaryColor: colorInfo })
          }
        })
      })

      document.querySelectorAll('.step-title-input, .step-note-input').forEach(input => {
        input.addEventListener('change', (e) => {
          const idx = parseInt(input.getAttribute('data-step-index')!)
          const field = input.getAttribute('data-field') as 'title' | 'note'
          const scheme = this.getSelectedScheme()
          if (scheme) {
            const newSteps = [...scheme.stepNotes]
            newSteps[idx] = { ...newSteps[idx], [field]: (e.target as HTMLInputElement | HTMLTextAreaElement).value }
            this.updateScheme(this.selectedId!, { stepNotes: newSteps })
          }
        })
      })

      document.querySelectorAll('[data-step-action]').forEach(btn => {
        btn.addEventListener('click', () => {
          const action = btn.getAttribute('data-step-action')!
          const idx = parseInt(btn.getAttribute('data-step-index')!)
          const scheme = this.getSelectedScheme()
          if (!scheme) return

          let newSteps = scheme.stepNotes.map(s => ({ ...s }))
          if (action === 'up' && idx > 0) {
            const temp = newSteps[idx - 1]
            newSteps[idx - 1] = newSteps[idx]
            newSteps[idx] = temp
          } else if (action === 'down' && idx < newSteps.length - 1) {
            const temp = newSteps[idx + 1]
            newSteps[idx + 1] = newSteps[idx]
            newSteps[idx] = temp
          } else if (action === 'delete') {
            if (newSteps.length <= 1) {
              alert('至少保留一个步骤')
              return
            }
            newSteps.splice(idx, 1)
          }
          newSteps = this.normalizeStepNotes(newSteps)
          this.updateScheme(this.selectedId!, { stepNotes: newSteps })
        })
      })

      document.getElementById('btn-add-step')?.addEventListener('click', () => {
        const scheme = this.getSelectedScheme()
        if (scheme) {
          const newSteps = [
            ...scheme.stepNotes.map(s => ({ ...s })),
            { step: scheme.stepNotes.length + 1, title: '', note: '' }
          ]
          this.updateScheme(this.selectedId!, { stepNotes: this.normalizeStepNotes(newSteps) })
        }
      })

      document.getElementById('btn-toggle-checks')?.addEventListener('click', () => {
        this.showChecks = !this.showChecks
        this.render()
      })

      const scheme = this.getSelectedScheme()
      if (scheme) {
        document.getElementById('btn-add-review')?.addEventListener('click', () => {
          const conclusion = (document.getElementById('review-conclusion') as HTMLSelectElement)?.value as ReviewConclusion
          const reviewer = (document.getElementById('review-reviewer') as HTMLInputElement)?.value?.trim()
          const comment = (document.getElementById('review-comment') as HTMLTextAreaElement)?.value?.trim()

          if (!reviewer) {
            alert('请输入评审人姓名')
            return
          }

          let newStatus: SchemeStatus = scheme.status
          if (conclusion === '通过') {
            newStatus = '已定稿'
          } else if (conclusion === '需调整') {
            newStatus = '需调整'
          }

          if (newStatus !== scheme.status && newStatus === '需调整') {
            const reason = prompt('请输入调整原因：', '')
            if (reason === null) return
            if (!reason.trim()) {
              alert('请输入调整原因')
              return
            }
            const newReason: AdjustmentReason = {
              id: generateId(),
              createdAt: Date.now(),
              content: reason.trim()
            }

            const statusBefore = scheme.status
            const reviewRecord: ReviewRecord = {
              id: generateId(),
              timestamp: Date.now(),
              conclusion,
              reviewer,
              comment: comment || '',
              statusBefore,
              statusAfter: newStatus
            }

            const fieldChange = this.generateFieldChange(scheme.id, 'status', statusBefore, newStatus, reviewer, reason.trim())

            const index = this.schemes.findIndex(s => s.id === scheme.id)
            if (index !== -1) {
              this.schemes[index] = {
                ...this.schemes[index],
                status: newStatus,
                reviewRecords: [...this.schemes[index].reviewRecords, reviewRecord],
                fieldChanges: [...this.schemes[index].fieldChanges, fieldChange],
                adjustmentReasons: [...this.schemes[index].adjustmentReasons, newReason],
                importIssues: undefined,
                updatedAt: Date.now()
              }
              this.save()
              this.syncExecutionOrdersWithScheme(scheme.id)
              this.propagateAdjustmentReasonToOrders(scheme.id, newReason)
              this.render()
            }
          } else if (newStatus !== scheme.status && newStatus === '已定稿') {
            const statusBefore = scheme.status
            const summary = this.autoGenerateSummary(scheme)
            const reviewRecord: ReviewRecord = {
              id: generateId(),
              timestamp: Date.now(),
              conclusion,
              reviewer,
              comment: comment || '',
              statusBefore,
              statusAfter: newStatus
            }

            const fieldChange = this.generateFieldChange(scheme.id, 'status', statusBefore, newStatus, reviewer, comment || '评审通过，自动定稿')

            const index = this.schemes.findIndex(s => s.id === scheme.id)
            if (index !== -1) {
              this.schemes[index] = {
                ...this.schemes[index],
                status: newStatus,
                reviewRecords: [...this.schemes[index].reviewRecords, reviewRecord],
                fieldChanges: [...this.schemes[index].fieldChanges, fieldChange],
                finalizedSummary: summary,
                importIssues: undefined,
                updatedAt: Date.now()
              }
              this.save()
              this.syncExecutionOrdersWithScheme(scheme.id)
              this.render()
            }
          } else {
            const reviewRecord: ReviewRecord = {
              id: generateId(),
              timestamp: Date.now(),
              conclusion,
              reviewer,
              comment: comment || '',
              statusBefore: scheme.status,
              statusAfter: scheme.status
            }

            const index = this.schemes.findIndex(s => s.id === scheme.id)
            if (index !== -1) {
              this.schemes[index] = {
                ...this.schemes[index],
                reviewRecords: [...this.schemes[index].reviewRecords, reviewRecord],
                updatedAt: Date.now()
              }
              this.save()
              this.render()
            }
          }
        })

        document.getElementById('btn-add-progress')?.addEventListener('click', () => {
          const operator = (document.getElementById('progress-operator') as HTMLInputElement)?.value?.trim()
          const content = (document.getElementById('progress-content') as HTMLTextAreaElement)?.value?.trim()

          if (!operator) {
            alert('请输入处理人姓名')
            return
          }
          if (!content) {
            alert('请输入进展说明')
            return
          }

          const progress: AdjustmentProgress = {
            id: generateId(),
            timestamp: Date.now(),
            content,
            operator
          }

          const index = this.schemes.findIndex(s => s.id === scheme.id)
          if (index !== -1) {
            this.schemes[index] = {
              ...this.schemes[index],
              adjustmentProgress: [...this.schemes[index].adjustmentProgress, progress],
              updatedAt: Date.now()
            }
            this.save()
            this.render()
          }
        })

        document.getElementById('btn-gen-summary')?.addEventListener('click', () => {
          const summary = this.autoGenerateSummary(scheme)
          const index = this.schemes.findIndex(s => s.id === scheme.id)
          if (index !== -1) {
            this.schemes[index] = {
              ...this.schemes[index],
              finalizedSummary: summary,
              importIssues: undefined,
              updatedAt: Date.now()
            }
            this.save()
            this.render()
          }
        })
      }

      document.querySelectorAll('[data-summary-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
          const tab = btn.getAttribute('data-summary-tab') as 'manager' | 'workbench'
          const schemeId = btn.getAttribute('data-scheme-id')!
          this.summaryTabManager[schemeId] = tab
          this.render()
        })
      })
    }
  }

  private bindWorkbenchEvents(): void {
    if (this.currentView !== 'workbench') return

    document.querySelectorAll('[data-wb-tab]').forEach(tab => {
      tab.addEventListener('click', () => {
        this.workbenchTab = tab.getAttribute('data-wb-tab') as WorkbenchTab
        this.render()
      })
    })

    document.querySelectorAll('[data-wb-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.workbenchView = btn.getAttribute('data-wb-view') as WorkbenchView
        this.render()
      })
    })

    document.getElementById('wb-filter-boxType')?.addEventListener('change', (e) => {
      this.workbenchFilters.boxType = (e.target as HTMLSelectElement).value
      this.render()
    })
    document.getElementById('wb-filter-mainColor')?.addEventListener('change', (e) => {
      this.workbenchFilters.mainColor = (e.target as HTMLSelectElement).value
      this.render()
    })
    document.getElementById('wb-filter-status')?.addEventListener('change', (e) => {
      this.workbenchFilters.status = (e.target as HTMLSelectElement).value as SchemeStatus | ''
      this.render()
    })
    document.getElementById('wb-filter-riskLevel')?.addEventListener('change', (e) => {
      this.workbenchFilters.riskLevel = (e.target as HTMLSelectElement).value as RiskLevel | ''
      this.render()
    })
    document.getElementById('wb-filter-minDuration')?.addEventListener('input', (e) => {
      const val = (e.target as HTMLInputElement).value
      this.workbenchFilters.minDuration = val === '' ? null : parseFloat(val)
      this.render()
    })
    document.getElementById('wb-filter-maxDuration')?.addEventListener('input', (e) => {
      const val = (e.target as HTMLInputElement).value
      this.workbenchFilters.maxDuration = val === '' ? null : parseFloat(val)
      this.render()
    })

    document.querySelectorAll('.wb-scheme-item').forEach(item => {
      item.addEventListener('click', () => {
        const id = item.getAttribute('data-wb-id')!
        this.workbenchSelectedId = id
        this.render()
      })
    })

    if (this.workbenchSelectedId && this.workbenchTab === 'list') {
      document.getElementById('wb-btn-duplicate')?.addEventListener('click', () => {
        this.duplicateScheme(this.workbenchSelectedId!)
      })
      document.getElementById('wb-btn-delete')?.addEventListener('click', () => {
        this.deleteScheme(this.workbenchSelectedId!)
      })

      document.querySelectorAll('[data-wb-status]').forEach(btn => {
        btn.addEventListener('click', () => {
          const status = btn.getAttribute('data-wb-status') as SchemeStatus
          this.tryUpdateStatus(this.workbenchSelectedId!, status)
        })
      })

      const scheme = this.getWorkbenchSelectedScheme()
      if (scheme) {
        document.getElementById('wb-btn-add-review')?.addEventListener('click', () => {
          const conclusion = (document.getElementById('wb-review-conclusion') as HTMLSelectElement)?.value as ReviewConclusion
          const reviewer = (document.getElementById('wb-review-reviewer') as HTMLInputElement)?.value?.trim()
          const comment = (document.getElementById('wb-review-comment') as HTMLTextAreaElement)?.value?.trim()

          if (!reviewer) {
            alert('请输入评审人姓名')
            return
          }

          let newStatus: SchemeStatus = scheme.status
          if (conclusion === '通过') {
            newStatus = '已定稿'
          } else if (conclusion === '需调整') {
            newStatus = '需调整'
          }

          if (newStatus !== scheme.status && newStatus === '需调整') {
            const reason = prompt('请输入调整原因：', '')
            if (reason === null) return
            if (!reason.trim()) {
              alert('请输入调整原因')
              return
            }
            const newReason: AdjustmentReason = {
              id: generateId(),
              createdAt: Date.now(),
              content: reason.trim()
            }

            const statusBefore = scheme.status
            const reviewRecord: ReviewRecord = {
              id: generateId(),
              timestamp: Date.now(),
              conclusion,
              reviewer,
              comment: comment || '',
              statusBefore,
              statusAfter: newStatus
            }

            const fieldChange = this.generateFieldChange(scheme.id, 'status', statusBefore, newStatus, reviewer, reason.trim())

            const index = this.schemes.findIndex(s => s.id === scheme.id)
            if (index !== -1) {
              this.schemes[index] = {
                ...this.schemes[index],
                status: newStatus,
                reviewRecords: [...this.schemes[index].reviewRecords, reviewRecord],
                fieldChanges: [...this.schemes[index].fieldChanges, fieldChange],
                adjustmentReasons: [...this.schemes[index].adjustmentReasons, newReason],
                importIssues: undefined,
                updatedAt: Date.now()
              }
              this.save()
              this.syncExecutionOrdersWithScheme(scheme.id)
              this.propagateAdjustmentReasonToOrders(scheme.id, newReason)
              this.render()
            }
          } else if (newStatus !== scheme.status && newStatus === '已定稿') {
            const statusBefore = scheme.status
            const summary = this.autoGenerateSummary(scheme)
            const reviewRecord: ReviewRecord = {
              id: generateId(),
              timestamp: Date.now(),
              conclusion,
              reviewer,
              comment: comment || '',
              statusBefore,
              statusAfter: newStatus
            }

            const fieldChange = this.generateFieldChange(scheme.id, 'status', statusBefore, newStatus, reviewer, comment || '评审通过，自动定稿')

            const index = this.schemes.findIndex(s => s.id === scheme.id)
            if (index !== -1) {
              this.schemes[index] = {
                ...this.schemes[index],
                status: newStatus,
                reviewRecords: [...this.schemes[index].reviewRecords, reviewRecord],
                fieldChanges: [...this.schemes[index].fieldChanges, fieldChange],
                finalizedSummary: summary,
                importIssues: undefined,
                updatedAt: Date.now()
              }
              this.save()
              this.syncExecutionOrdersWithScheme(scheme.id)
              this.render()
            }
          } else {
            const reviewRecord: ReviewRecord = {
              id: generateId(),
              timestamp: Date.now(),
              conclusion,
              reviewer,
              comment: comment || '',
              statusBefore: scheme.status,
              statusAfter: scheme.status
            }

            const index = this.schemes.findIndex(s => s.id === scheme.id)
            if (index !== -1) {
              this.schemes[index] = {
                ...this.schemes[index],
                reviewRecords: [...this.schemes[index].reviewRecords, reviewRecord],
                updatedAt: Date.now()
              }
              this.save()
              this.render()
            }
          }
        })

        document.getElementById('wb-btn-add-progress')?.addEventListener('click', () => {
          const operator = (document.getElementById('wb-progress-operator') as HTMLInputElement)?.value?.trim()
          const content = (document.getElementById('wb-progress-content') as HTMLTextAreaElement)?.value?.trim()

          if (!operator) {
            alert('请输入处理人姓名')
            return
          }
          if (!content) {
            alert('请输入进展说明')
            return
          }

          const progress: AdjustmentProgress = {
            id: generateId(),
            timestamp: Date.now(),
            content,
            operator
          }

          const index = this.schemes.findIndex(s => s.id === scheme.id)
          if (index !== -1) {
            this.schemes[index] = {
              ...this.schemes[index],
              adjustmentProgress: [...this.schemes[index].adjustmentProgress, progress],
              updatedAt: Date.now()
            }
            this.save()
            this.render()
          }
        })

        document.getElementById('wb-btn-gen-summary')?.addEventListener('click', () => {
          const summary = this.autoGenerateSummary(scheme)
          const index = this.schemes.findIndex(s => s.id === scheme.id)
          if (index !== -1) {
            this.schemes[index] = {
              ...this.schemes[index],
              finalizedSummary: summary,
              importIssues: undefined,
              updatedAt: Date.now()
            }
            this.save()
            this.render()
          }
        })
      }

      document.querySelectorAll('[data-summary-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
          const tab = btn.getAttribute('data-summary-tab') as 'manager' | 'workbench'
          const schemeId = btn.getAttribute('data-scheme-id')!
          this.summaryTabManager[schemeId] = tab
          this.render()
        })
      })

      if (this.workbenchTab === 'list' && this.workbenchSelectedId) {
        document.getElementById('wb-btn-create-execution')?.addEventListener('click', () => {
          const result = this.createExecutionOrderFromScheme(this.workbenchSelectedId!)
          if (result) {
            this.selectedExecutionId = result.id
            this.workbenchTab = 'execution'
            this.saveExecution()
            this.render()
          }
        })
      }
    }

    if (this.workbenchTab === 'execution') {
        document.querySelectorAll('[data-exec-quadrant]').forEach(btn => {
          btn.addEventListener('click', () => {
            const key = btn.getAttribute('data-exec-quadrant') as 'all' | ExecutionStatus
            this.executionQuadrant = key
            if (key !== 'all') {
              this.executionFilters.status = ''
            }
            this.render()
          })
        })

        document.getElementById('exec-filter-boxType')?.addEventListener('change', (e) => {
          this.executionFilters.boxType = (e.target as HTMLSelectElement).value
          this.render()
        })
        document.getElementById('exec-filter-riskLevel')?.addEventListener('change', (e) => {
          this.executionFilters.riskLevel = (e.target as HTMLSelectElement).value as RiskLevel | ''
          this.render()
        })
        document.getElementById('exec-filter-status')?.addEventListener('change', (e) => {
          this.executionFilters.status = (e.target as HTMLSelectElement).value as ExecutionStatus | ''
          if (this.executionFilters.status) {
            this.executionQuadrant = 'all'
          }
          this.render()
        })
        document.getElementById('exec-filter-executor')?.addEventListener('input', (e) => {
          this.executionFilters.executor = (e.target as HTMLInputElement).value.trim()
          this.render()
        })
        document.getElementById('exec-filter-archived')?.addEventListener('change', (e) => {
          this.executionFilters.showArchived = (e.target as HTMLInputElement).checked
          this.render()
        })

        document.querySelectorAll('[data-exec-id]').forEach(item => {
          item.addEventListener('click', () => {
            const id = item.getAttribute('data-exec-id')!
            this.selectedExecutionId = id
            this.render()
          })
        })

        const selectedExec = this.getSelectedExecution()
        if (selectedExec) {
          document.getElementById('exec-btn-view-scheme')?.addEventListener('click', () => {
            this.workbenchSelectedId = selectedExec.schemeId
            this.workbenchTab = 'list'
            this.render()
          })

          document.getElementById('exec-btn-create-from-scheme')?.addEventListener('click', () => {
            const result = this.createExecutionOrderFromScheme(selectedExec.schemeId)
            if (result) {
              this.selectedExecutionId = result.id
              this.saveExecution()
              this.render()
            }
          })

          document.getElementById('exec-btn-start')?.addEventListener('click', () => {
            const executor = (document.getElementById('exec-start-executor') as HTMLInputElement)?.value?.trim()
            if (!executor) {
              alert('请输入执行人姓名')
              return
            }
            if (this.startExecution(selectedExec.id, executor)) {
              this.saveExecution()
              this.render()
            }
          })

          document.getElementById('exec-btn-submit-test')?.addEventListener('click', () => {
            const result = (document.getElementById('exec-test-result') as HTMLSelectElement)?.value as TestResult
            const executor = (document.getElementById('exec-test-executor') as HTMLInputElement)?.value?.trim()
            const hoursVal = (document.getElementById('exec-test-hours') as HTMLInputElement)?.value
            const issues = (document.getElementById('exec-test-issues') as HTMLTextAreaElement)?.value?.trim() || ''
            const suggestions = (document.getElementById('exec-test-suggestions') as HTMLTextAreaElement)?.value?.trim() || ''

            if (!executor) {
              alert('请输入执行人姓名')
              return
            }
            if (result === '需调整' && !suggestions) {
              alert('结果为「需调整」时，必须填写后续处理建议')
              return
            }

            const actualHours = hoursVal === '' ? null : parseFloat(hoursVal)
            if (this.recordTestResult(selectedExec.id, result, executor, actualHours, issues, suggestions)) {
              this.saveExecution()
              this.save()
              this.render()
            }
          })

          document.getElementById('exec-btn-add-progress')?.addEventListener('click', () => {
            const operator = (document.getElementById('exec-progress-operator') as HTMLInputElement)?.value?.trim()
            const content = (document.getElementById('exec-progress-content') as HTMLTextAreaElement)?.value?.trim()

            if (!operator) {
              alert('请输入处理人姓名')
              return
            }
            if (!content) {
              alert('请输入进展说明')
              return
            }

            if (this.addExecutionProgress(selectedExec.id, content, operator)) {
              this.saveExecution()
              this.save()
              this.render()
            }
          })
        }
      }
    }

  private escapeHtml(str: string): string {
    const div = document.createElement('div')
    div.textContent = str
    return div.innerHTML
  }
}

new App()
