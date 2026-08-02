import type {
  PatternScheme,
  ColorInfo,
  StepNote,
  SchemeStatus,
  LineMethod,
  RiskLevel,
  ReviewRecord,
  FieldChange,
  AdjustmentReason,
  AdjustmentProgress,
  FinalizedSummary,
  ReviewConclusion,
  ChangeField,
  ExecutionOrder,
  ExecutionStatus,
  TestRecord,
  TestResult,
  SchemeArchiveV1,
  ImportIssue,
  ImportReport
} from '../types'
import { BOX_TYPES, COLORS, LINE_METHODS, STATUSES, RISK_LEVELS, EXECUTION_STATUSES, TEST_RESULTS } from '../constants'

const STORAGE_KEY = 'lacquer_pattern_schemes'
const EXECUTION_STORAGE_KEY = 'lacquer_execution_orders'

const REVIEW_CONCLUSIONS: ReviewConclusion[] = ['通过', '需调整', '待定', '驳回']
const CHANGE_FIELDS: ChangeField[] = [
  'name', 'boxType', 'mainColor', 'secondaryColor', 'lineMethod',
  'coatingCount', 'durationHours', 'targetAudience', 'operationReminder',
  'status', 'colorDescription', 'riskLevel', 'stepNotes'
]

function isValidColorInfo(obj: unknown): obj is ColorInfo {
  if (!obj || typeof obj !== 'object') return false
  const c = obj as Record<string, unknown>
  return typeof c.name === 'string' && typeof c.hex === 'string'
}

function isValidStepNote(obj: unknown): obj is StepNote {
  if (!obj || typeof obj !== 'object') return false
  const s = obj as Record<string, unknown>
  return typeof s.step === 'number' && typeof s.title === 'string' && typeof s.note === 'string'
}

function isInArray<T>(value: unknown, arr: readonly T[]): value is T {
  return arr.includes(value as T)
}

function isValidReviewRecord(obj: unknown): obj is ReviewRecord {
  if (!obj || typeof obj !== 'object') return false
  const r = obj as Record<string, unknown>
  return (
    typeof r.id === 'string' &&
    typeof r.timestamp === 'number' &&
    isInArray(r.conclusion, REVIEW_CONCLUSIONS) &&
    typeof r.reviewer === 'string' &&
    typeof r.comment === 'string' &&
    isInArray(r.statusBefore, STATUSES) &&
    isInArray(r.statusAfter, STATUSES)
  )
}

function isValidFieldChange(obj: unknown): obj is FieldChange {
  if (!obj || typeof obj !== 'object') return false
  const f = obj as Record<string, unknown>
  return (
    typeof f.id === 'string' &&
    typeof f.timestamp === 'number' &&
    isInArray(f.field, CHANGE_FIELDS) &&
    typeof f.fieldLabel === 'string' &&
    typeof f.beforeValue === 'string' &&
    typeof f.afterValue === 'string' &&
    typeof f.operator === 'string'
  )
}

function isValidAdjustmentReason(obj: unknown): obj is AdjustmentReason {
  if (!obj || typeof obj !== 'object') return false
  const a = obj as Record<string, unknown>
  return (
    typeof a.id === 'string' &&
    typeof a.createdAt === 'number' &&
    typeof a.content === 'string'
  )
}

function isValidAdjustmentProgress(obj: unknown): obj is AdjustmentProgress {
  if (!obj || typeof obj !== 'object') return false
  const a = obj as Record<string, unknown>
  return (
    typeof a.id === 'string' &&
    typeof a.timestamp === 'number' &&
    typeof a.content === 'string' &&
    typeof a.operator === 'string'
  )
}

function isValidFinalizedSummary(obj: unknown): obj is FinalizedSummary {
  if (!obj || typeof obj !== 'object') return false
  const f = obj as Record<string, unknown>
  if (typeof f.generatedAt !== 'number') return false
  const mv = f.managerView as Record<string, unknown> | undefined
  const wv = f.workbenchView as Record<string, unknown> | undefined
  if (!mv || !wv) return false
  if (typeof mv.decisionBasis !== 'string' || typeof mv.riskAssessment !== 'string') return false
  if (!Array.isArray(mv.keyHighlights) || !mv.keyHighlights.every(h => typeof h === 'string')) return false
  if (typeof wv.executionStandard !== 'string' || typeof wv.qualityRequirements !== 'string') return false
  if (!Array.isArray(wv.keyPoints) || !wv.keyPoints.every(k => typeof k === 'string')) return false
  return true
}

function validateReviewRecords(arr: unknown, schemeName: string, issues: ImportIssue[]): ReviewRecord[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined) issues.push({ severity: 'fixed', message: `方案「${schemeName}」：评审记录格式无效，已重置` })
    return []
  }
  const valid: ReviewRecord[] = []
  arr.forEach((item, i) => {
    if (isValidReviewRecord(item)) {
      valid.push(item)
    } else {
      issues.push({ severity: 'fixed', message: `方案「${schemeName}」：第 ${i + 1} 条评审记录无效，已跳过` })
    }
  })
  return valid
}

function validateFieldChanges(arr: unknown, schemeName: string, issues: ImportIssue[]): FieldChange[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined) issues.push({ severity: 'fixed', message: `方案「${schemeName}」：变更记录格式无效，已重置` })
    return []
  }
  const valid: FieldChange[] = []
  arr.forEach((item, i) => {
    if (isValidFieldChange(item)) {
      valid.push(item)
    } else {
      issues.push({ severity: 'fixed', message: `方案「${schemeName}」：第 ${i + 1} 条变更记录无效，已跳过` })
    }
  })
  return valid
}

function validateAdjustmentReasons(arr: unknown, schemeName: string, issues: ImportIssue[]): AdjustmentReason[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined) issues.push({ severity: 'fixed', message: `方案「${schemeName}」：调整原因格式无效，已重置` })
    return []
  }
  const valid: AdjustmentReason[] = []
  arr.forEach((item, i) => {
    if (isValidAdjustmentReason(item)) {
      valid.push(item)
    } else {
      issues.push({ severity: 'fixed', message: `方案「${schemeName}」：第 ${i + 1} 条调整原因无效，已跳过` })
    }
  })
  return valid
}

function validateAdjustmentProgress(arr: unknown, schemeName: string, issues: ImportIssue[]): AdjustmentProgress[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined) issues.push({ severity: 'fixed', message: `方案「${schemeName}」：调整进展格式无效，已重置` })
    return []
  }
  const valid: AdjustmentProgress[] = []
  arr.forEach((item, i) => {
    if (isValidAdjustmentProgress(item)) {
      valid.push(item)
    } else {
      issues.push({ severity: 'fixed', message: `方案「${schemeName}」：第 ${i + 1} 条调整进展无效，已跳过` })
    }
  })
  return valid
}

function validateFinalizedSummary(obj: unknown, schemeName: string, issues: ImportIssue[]): FinalizedSummary | null {
  if (obj === null || obj === undefined) return null
  if (isValidFinalizedSummary(obj)) return obj
  issues.push({ severity: 'fixed', message: `方案「${schemeName}」：定稿摘要格式无效，已重置` })
  return null
}

// 颜色字段统一为 { name, hex }；兼容旧版本字符串写法，空字符串色值显式修正并上报
function normalizeColorInfo(
  value: unknown,
  fallback: ColorInfo,
  fieldLabel: string,
  itemLabel: string,
  issues: ImportIssue[]
): ColorInfo {
  if (typeof value === 'string') {
    const byName = COLORS.find(c => c.name === value)
    if (byName) {
      issues.push({ severity: 'fixed', message: `${itemLabel}：${fieldLabel}为旧版本字符串字段「${value}」，已按 { name, hex } 结构迁移` })
      return byName
    }
    issues.push({ severity: 'fixed', message: `${itemLabel}：${fieldLabel}字符串「${value}」无法识别，已自动修正为「${fallback.name}」` })
    return fallback
  }
  if (isValidColorInfo(value)) {
    if (!value.name.trim() || !value.hex.trim()) {
      const byName = COLORS.find(c => c.name === value.name)
      const which = !value.name.trim() ? '名称' : '色值'
      issues.push({ severity: 'fixed', message: `${itemLabel}：${fieldLabel}${which}为空字符串，已自动修正为「${(byName || fallback).name}」` })
      return byName || fallback
    }
    return value
  }
  const byName = COLORS.find(c => c.name === (value as ColorInfo | undefined)?.name)
  issues.push({ severity: 'fixed', message: `${itemLabel}：${fieldLabel}格式无效（须为 { name, hex }），已自动修正为「${(byName || fallback).name}」` })
  return byName || fallback
}

// 按《漆艺方案归档/API v1》校验单个方案归档对象
// 非对象条目返回 null（由调用方丢弃并记录 error）
function validateScheme(obj: unknown, index: number, issues: ImportIssue[]): PatternScheme | null {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    issues.push({ severity: 'error', message: `第 ${index + 1} 项：不是有效的方案对象，已丢弃` })
    return null
  }
  const o = obj as Record<string, unknown>

  const rawName = typeof o.name === 'string' ? o.name.trim() : ''
  const itemLabel = rawName ? `方案「${rawName}」` : `第 ${index + 1} 项`

  // 主键：v1 归档使用 schemeId，禁止与展示用 id 混用；旧版本格式迁移时显式上报
  let rawId = ''
  if (o.archiveType === 'SchemeArchiveV1') {
    if (typeof o.schemeId === 'string' && o.schemeId) rawId = o.schemeId
    if (typeof o.id === 'string' && o.id && o.id !== rawId) {
      issues.push({ severity: 'warning', message: `${itemLabel}：同时存在 schemeId 与展示用 id，已按规范以 schemeId 为准，忽略 id 字段` })
    }
  } else {
    if (typeof o.schemeId === 'string' && o.schemeId) rawId = o.schemeId
    else if (typeof o.id === 'string' && o.id) rawId = o.id
    issues.push({ severity: 'warning', message: `${itemLabel}：旧版本字段格式（缺少 archiveType: 'SchemeArchiveV1'），已按 v1 迁移，主键取自「${typeof o.schemeId === 'string' && o.schemeId ? 'schemeId' : 'id'}」` })
  }
  if (!rawId) {
    rawId = generateId()
    issues.push({ severity: 'fixed', message: `${itemLabel}：缺少方案主键 schemeId，已自动生成` })
  }

  const name = typeof o.name === 'string' ? o.name : ''
  if (!name.trim()) {
    issues.push({ severity: 'fixed', message: `第 ${index + 1} 项：缺少方案名称，已自动填写` })
  }

  const boxType = isInArray(o.boxType, BOX_TYPES) ? o.boxType : BOX_TYPES[0]
  if (!isInArray(o.boxType, BOX_TYPES)) {
    issues.push({ severity: 'fixed', message: `${itemLabel}：盒型「${String(o.boxType)}」无效，已自动修正为「${boxType}」` })
  }

  const mainColor = normalizeColorInfo(o.mainColor, COLORS[0], '主色', itemLabel, issues)
  const secondaryColor = normalizeColorInfo(o.secondaryColor, COLORS[3], '辅色', itemLabel, issues)

  const lineMethod = isInArray(o.lineMethod, LINE_METHODS) ? o.lineMethod : '描金'
  if (!isInArray(o.lineMethod, LINE_METHODS)) {
    issues.push({ severity: 'fixed', message: `${itemLabel}：描线方式无效，已自动修正为「描金」` })
  }

  // 罩面次数：仅接受正整数或 null；0、负数、非数字均置为未填写并上报
  let coatingCount: number | null = null
  if (o.coatingCount === null || o.coatingCount === undefined) {
    coatingCount = null
  } else if (typeof o.coatingCount === 'number' && Number.isInteger(o.coatingCount) && o.coatingCount > 0) {
    coatingCount = o.coatingCount
  } else {
    issues.push({ severity: 'fixed', message: `${itemLabel}：罩面次数「${String(o.coatingCount)}」无效（须为正整数或 null），已置为未填写` })
  }

  const durationHours = typeof o.durationHours === 'number' && o.durationHours >= 0 ? o.durationHours : 4
  if (!(typeof o.durationHours === 'number' && o.durationHours >= 0)) {
    issues.push({ severity: 'fixed', message: `${itemLabel}：时长无效，已自动修正为 4 小时` })
  }

  const targetAudience = typeof o.targetAudience === 'string' ? o.targetAudience : ''
  const operationReminder = typeof o.operationReminder === 'string' ? o.operationReminder : ''

  const status = isInArray(o.status, STATUSES) ? o.status : '待试配'
  if (!isInArray(o.status, STATUSES)) {
    issues.push({ severity: 'fixed', message: `${itemLabel}：状态无效，已自动修正为「待试配」` })
  }

  const colorDescription = typeof o.colorDescription === 'string' ? o.colorDescription : ''

  // 工艺步骤必须为 stepNotes: StepNote[]；序号乱序时按序号重排为 1~n
  let stepNotes: StepNote[] = [{ step: 1, title: '制胎', note: '' }]
  if (Array.isArray(o.stepNotes) && o.stepNotes.length > 0) {
    let invalidCount = 0
    stepNotes = o.stepNotes.map((s, i) => {
      if (isValidStepNote(s)) return s
      invalidCount++
      return { step: i + 1, title: `步骤${i + 1}`, note: '' }
    })
    if (invalidCount > 0) {
      issues.push({ severity: 'fixed', message: `${itemLabel}：${invalidCount} 条步骤格式无效（须为 StepNote[]），已自动修正` })
    }
    const isOrdered = stepNotes.every((s, i) => s.step === i + 1)
    if (!isOrdered) {
      stepNotes = [...stepNotes]
        .sort((a, b) => a.step - b.step)
        .map((s, i) => ({ ...s, step: i + 1 }))
      issues.push({ severity: 'fixed', message: `${itemLabel}：步骤序号乱序，已按序号重排为 1~${stepNotes.length}` })
    }
  } else {
    issues.push({ severity: 'fixed', message: `${itemLabel}：stepNotes 为空或缺失，已自动添加默认步骤` })
  }

  const riskLevel = isInArray(o.riskLevel, RISK_LEVELS) ? o.riskLevel : '中'
  if (!isInArray(o.riskLevel, RISK_LEVELS)) {
    issues.push({ severity: 'fixed', message: `${itemLabel}：风险等级无效，已自动修正为「中」` })
  }

  const now = Date.now()
  const schemeNameForLog = name || `方案${index + 1}`

  const reviewRecords = validateReviewRecords(o.reviewRecords, schemeNameForLog, issues)
  const fieldChanges = validateFieldChanges(o.fieldChanges, schemeNameForLog, issues)
  const adjustmentReasons = validateAdjustmentReasons(o.adjustmentReasons, schemeNameForLog, issues)
  const adjustmentProgress = validateAdjustmentProgress(o.adjustmentProgress, schemeNameForLog, issues)
  const finalizedSummary = validateFinalizedSummary(o.finalizedSummary, schemeNameForLog, issues)

  if (status === '已定稿' && !finalizedSummary) {
    issues.push({ severity: 'warning', message: `${itemLabel}：状态为「已定稿」但缺少定稿摘要，摘要可信度不足，请重新生成摘要后再归档` })
  }

  const scheme: PatternScheme = {
    id: rawId,
    name: name || `方案${index + 1}`,
    boxType,
    mainColor,
    secondaryColor,
    lineMethod,
    coatingCount,
    durationHours,
    targetAudience,
    operationReminder,
    status,
    colorDescription,
    stepNotes,
    riskLevel,
    createdAt: typeof o.createdAt === 'number' && o.createdAt > 0 ? o.createdAt : now,
    updatedAt: typeof o.updatedAt === 'number' && o.updatedAt > 0 ? o.updatedAt : now,
    reviewRecords,
    fieldChanges,
    adjustmentReasons,
    adjustmentProgress,
    finalizedSummary
  }

  return scheme
}

export function loadSchemes(): PatternScheme[] {
  try {
    const data = sessionStorage.getItem(STORAGE_KEY)
    if (data) {
      const parsed = JSON.parse(data)
      if (Array.isArray(parsed)) {
        const discardedIssues: ImportIssue[] = []
        return parsed
          .map((item, i) => validateScheme(item, i, discardedIssues))
          .filter((s): s is PatternScheme => s !== null)
      }
    }
  } catch (e) {
    console.error('Failed to load schemes from storage:', e)
  }
  return []
}

export function saveSchemes(schemes: PatternScheme[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(schemes))
  } catch (e) {
    console.error('Failed to save schemes to storage:', e)
  }
}

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8)
}

// 导出为《漆艺方案归档/API v1》归档格式：SchemeArchiveV1[]，主键 schemeId
export function exportToJson(schemes: PatternScheme[]): void {
  const archives: SchemeArchiveV1[] = schemes.map(({ id, ...rest }) => ({
    archiveType: 'SchemeArchiveV1',
    schemeId: id,
    ...rest
  }))
  const dataStr = JSON.stringify(archives, null, 2)
  const blob = new Blob([dataStr], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
    link.download = `非遗漆艺盒纹样试配方案_${new Date().toLocaleDateString('zh-CN').replace(/\//g, '-')}.json`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

// 导入存量 JSON 方案库：完整校验并返回导入报告，不再静默修正或丢弃
// existingIds 用于检测与当前方案库重复的主键
export function importFromJson(file: File, existingIds: Set<string> = new Set()): Promise<ImportReport> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string
        let data: unknown
        try {
          data = JSON.parse(content)
        } catch (parseErr) {
          reject(new Error('JSON 解析失败，请检查文件格式是否正确'))
          return
        }

        if (!Array.isArray(data)) {
          reject(new Error('JSON 文件格式不正确，根节点应该是方案归档数组（SchemeArchiveV1[]）'))
          return
        }

        if (data.length === 0) {
          reject(new Error('JSON 文件中没有方案数据'))
          return
        }

        const issues: ImportIssue[] = []
        const validatedSchemes: PatternScheme[] = []
        const usedIds = new Set(existingIds)
        let droppedCount = 0
        let legacyCount = 0

        data.forEach((item, index) => {
          if (item && typeof item === 'object' && !Array.isArray(item) &&
              (item as Record<string, unknown>).archiveType !== 'SchemeArchiveV1') {
            legacyCount++
          }
          const scheme = validateScheme(item, index, issues)
          if (!scheme) {
            droppedCount++
            return
          }
          if (usedIds.has(scheme.id)) {
            const duplicated = scheme.id
            let newId = generateId()
            while (usedIds.has(newId)) newId = generateId()
            scheme.id = newId
            issues.push({ severity: 'fixed', message: `方案「${scheme.name}」：schemeId「${duplicated}」与已有方案重复，已重新生成主键「${newId}」` })
          }
          usedIds.add(scheme.id)
          validatedSchemes.push(scheme)
        })

        resolve({
          schemes: validatedSchemes,
          issues,
          importedCount: validatedSchemes.length,
          droppedCount,
          legacyCount
        })
      } catch (err) {
        reject(new Error(`导入失败：${(err as Error).message}`))
      }
    }
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsText(file)
  })
}

function isValidTestRecord(obj: unknown): obj is TestRecord {
  if (!obj || typeof obj !== 'object') return false
  const t = obj as Record<string, unknown>
  return (
    typeof t.id === 'string' &&
    typeof t.timestamp === 'number' &&
    isInArray(t.result, TEST_RESULTS) &&
    typeof t.executor === 'string' &&
    (t.actualHours === null || typeof t.actualHours === 'number') &&
    typeof t.issues === 'string' &&
    typeof t.suggestions === 'string' &&
    isInArray(t.statusBefore, EXECUTION_STATUSES) &&
    isInArray(t.statusAfter, EXECUTION_STATUSES)
  )
}

function validateTestRecords(arr: unknown): TestRecord[] {
  if (!Array.isArray(arr)) return []
  return arr.filter(isValidTestRecord)
}

function validateExecutionOrder(obj: unknown, index: number): ExecutionOrder {
  const o = (obj || {}) as Record<string, unknown>
  const now = Date.now()

  const schemeId = typeof o.schemeId === 'string' ? o.schemeId : ''
  const schemeName = typeof o.schemeName === 'string' ? o.schemeName : `试制任务${index + 1}`
  const status: ExecutionStatus = isInArray(o.status, EXECUTION_STATUSES) ? o.status : '待执行'
  const boxType = isInArray(o.boxType, BOX_TYPES) ? o.boxType : BOX_TYPES[0]
  const mainColor = isValidColorInfo(o.mainColor) ? o.mainColor : COLORS[0]
  const secondaryColor = isValidColorInfo(o.secondaryColor) ? o.secondaryColor : COLORS[3]
  const lineMethod = isInArray(o.lineMethod, LINE_METHODS) ? o.lineMethod : '描金'
  const coatingCount = typeof o.coatingCount === 'number' && Number.isInteger(o.coatingCount) && o.coatingCount > 0 ? o.coatingCount : null
  const durationHours = typeof o.durationHours === 'number' && o.durationHours >= 0 ? o.durationHours : 4
  const targetAudience = typeof o.targetAudience === 'string' ? o.targetAudience : ''
  const operationReminder = typeof o.operationReminder === 'string' ? o.operationReminder : ''
  const colorDescription = typeof o.colorDescription === 'string' ? o.colorDescription : ''
  const riskLevel = isInArray(o.riskLevel, RISK_LEVELS) ? o.riskLevel : '中'

  let stepNotes: StepNote[] = [{ step: 1, title: '制胎', note: '' }]
  if (Array.isArray(o.stepNotes) && o.stepNotes.length > 0) {
    stepNotes = o.stepNotes
      .map((s, i) => {
        if (isValidStepNote(s)) return s
        return { step: i + 1, title: `步骤${i + 1}`, note: '' }
      })
      .filter((s): s is StepNote => s !== null)
  }

  const testRecords = validateTestRecords(o.testRecords)
  const missingInfo = Array.isArray(o.missingInfo) && o.missingInfo.every(m => typeof m === 'string') ? o.missingInfo : []
  const adjustmentReasons = validateAdjustmentReasons(o.adjustmentReasons, schemeName, [])
  const adjustmentProgress = validateAdjustmentProgress(o.adjustmentProgress, schemeName, [])
  const currentExecutor = typeof o.currentExecutor === 'string' ? o.currentExecutor : null
  const totalActualHours = typeof o.totalActualHours === 'number' && o.totalActualHours >= 0 ? o.totalActualHours : 0

  return {
    id: typeof o.id === 'string' && o.id ? o.id : generateId(),
    schemeId,
    schemeName,
    status,
    boxType,
    mainColor,
    secondaryColor,
    lineMethod,
    coatingCount,
    durationHours,
    targetAudience,
    operationReminder,
    stepNotes,
    riskLevel,
    colorDescription,
    createdAt: typeof o.createdAt === 'number' && o.createdAt > 0 ? o.createdAt : now,
    updatedAt: typeof o.updatedAt === 'number' && o.updatedAt > 0 ? o.updatedAt : now,
    startedAt: typeof o.startedAt === 'number' && o.startedAt > 0 ? o.startedAt : null,
    completedAt: typeof o.completedAt === 'number' && o.completedAt > 0 ? o.completedAt : null,
    testRecords,
    missingInfo,
    adjustmentReasons,
    adjustmentProgress,
    currentExecutor,
    totalActualHours
  }
}

export function loadExecutionOrders(): ExecutionOrder[] {
  try {
    const data = sessionStorage.getItem(EXECUTION_STORAGE_KEY)
    if (data) {
      const parsed = JSON.parse(data)
      if (Array.isArray(parsed)) {
        return parsed.map((item, i) => validateExecutionOrder(item, i))
      }
    }
  } catch (e) {
    console.error('Failed to load execution orders from storage:', e)
  }
  return []
}

export function saveExecutionOrders(orders: ExecutionOrder[]): void {
  try {
    sessionStorage.setItem(EXECUTION_STORAGE_KEY, JSON.stringify(orders))
  } catch (e) {
    console.error('Failed to save execution orders to storage:', e)
  }
}
