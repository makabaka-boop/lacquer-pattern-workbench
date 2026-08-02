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
  ImportIssue,
  ImportResult,
  ImportIssueSeverity,
  ArchiveVersion
} from '../types'
import {
  ARCHIVE_VERSION_V1,
  EXECUTION_SNAPSHOT_VERSION_V1
} from '../types'
import { BOX_TYPES, COLORS, LINE_METHODS, STATUSES, RISK_LEVELS, EXECUTION_STATUSES, TEST_RESULTS } from '../constants'

const STORAGE_KEY = 'lacquer_pattern_schemes'
const EXECUTION_STORAGE_KEY = 'lacquer_execution_orders'

const REVIEW_CONCLUSIONS: ReviewConclusion[] = ['通过', '需调整', '待定', '驳回']
const CHANGE_FIELDS: ChangeField[] = [
  'name', 'boxType', 'mainColor', 'secondaryColor', 'lineMethod',
  'coatingCount', 'durationHours', 'targetAudience', 'operationReminder',
  'status', 'colorDescription', 'riskLevel', 'stepNotes', 'finalizedSummary'
]

const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

function isInArray<T>(value: unknown, arr: readonly T[]): value is T {
  return arr.includes(value as T)
}

function isValidHexColor(hex: string): boolean {
  return HEX_COLOR_REGEX.test(hex.trim())
}

function makeIssue(
  row: number,
  schemeName: string,
  severity: ImportIssueSeverity,
  code: ImportIssue['code'],
  message: string,
  extra: Partial<ImportIssue> = {}
): ImportIssue {
  return {
    row,
    schemeName,
    severity,
    code,
    message,
    autoFixed: false,
    ...extra
  }
}

function isObjectLike(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isValidColorInfoShape(obj: unknown): obj is ColorInfo {
  if (!isObjectLike(obj)) return false
  return typeof obj.name === 'string' && typeof obj.hex === 'string'
}

function isValidStepNoteShape(obj: unknown): obj is StepNote {
  if (!isObjectLike(obj)) return false
  return typeof obj.step === 'number' && typeof obj.title === 'string' && typeof obj.note === 'string'
}

function isValidReviewRecord(obj: unknown): obj is ReviewRecord {
  if (!isObjectLike(obj)) return false
  return (
    typeof obj.id === 'string' &&
    typeof obj.timestamp === 'number' &&
    isInArray(obj.conclusion, REVIEW_CONCLUSIONS) &&
    typeof obj.reviewer === 'string' &&
    typeof obj.comment === 'string' &&
    isInArray(obj.statusBefore, STATUSES) &&
    isInArray(obj.statusAfter, STATUSES)
  )
}

function isValidFieldChange(obj: unknown): obj is FieldChange {
  if (!isObjectLike(obj)) return false
  return (
    typeof obj.id === 'string' &&
    typeof obj.timestamp === 'number' &&
    isInArray(obj.field, CHANGE_FIELDS) &&
    typeof obj.fieldLabel === 'string' &&
    typeof obj.beforeValue === 'string' &&
    typeof obj.afterValue === 'string' &&
    typeof obj.operator === 'string'
  )
}

function isValidAdjustmentReason(obj: unknown): obj is AdjustmentReason {
  if (!isObjectLike(obj)) return false
  return (
    typeof obj.id === 'string' &&
    typeof obj.createdAt === 'number' &&
    typeof obj.content === 'string'
  )
}

function isValidAdjustmentProgress(obj: unknown): obj is AdjustmentProgress {
  if (!isObjectLike(obj)) return false
  return (
    typeof obj.id === 'string' &&
    typeof obj.timestamp === 'number' &&
    typeof obj.content === 'string' &&
    typeof obj.operator === 'string'
  )
}

function isValidFinalizedSummary(obj: unknown): obj is FinalizedSummary {
  if (!isObjectLike(obj)) return false
  if (typeof obj.generatedAt !== 'number') return false
  const mv = obj.managerView as Record<string, unknown> | undefined
  const wv = obj.workbenchView as Record<string, unknown> | undefined
  if (!mv || !wv) return false
  if (typeof mv.decisionBasis !== 'string' || typeof mv.riskAssessment !== 'string') return false
  if (!Array.isArray(mv.keyHighlights) || !mv.keyHighlights.every(h => typeof h === 'string')) return false
  if (typeof wv.executionStandard !== 'string' || typeof wv.qualityRequirements !== 'string') return false
  if (!Array.isArray(wv.keyPoints) || !wv.keyPoints.every(k => typeof k === 'string')) return false
  return true
}

function validateColorField(
  value: unknown,
  fieldName: string,
  row: number,
  schemeName: string,
  issues: ImportIssue[]
): ColorInfo | null {
  if (value === undefined || value === null) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_COLOR', `${fieldName}缺失，必须为 { name, hex } 结构`, { field: fieldName }))
    return null
  }

  if (!isValidColorInfoShape(value)) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_COLOR', `${fieldName}格式无效，必须为 { name, hex } 结构`, { field: fieldName, originalValue: value }))
    return null
  }

  const name = value.name.trim()
  const hex = value.hex.trim()

  if (name === '') {
    issues.push(makeIssue(row, schemeName, 'warning', 'EMPTY_COLOR_NAME', `${fieldName}的 name 为空字符串`, { field: `${fieldName}.name`, originalValue: value.name }))
  }

  if (hex === '') {
    issues.push(makeIssue(row, schemeName, 'error', 'EMPTY_COLOR_HEX', `${fieldName}的 hex 为空字符串，必须为合法十六进制色值`, { field: `${fieldName}.hex`, originalValue: value.hex }))
    return null
  }

  if (!isValidHexColor(hex)) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_COLOR', `${fieldName}的 hex「${hex}」不是合法的十六进制色值`, { field: `${fieldName}.hex`, originalValue: hex }))
    return null
  }

  const matched = COLORS.find(c => c.hex.toLowerCase() === hex.toLowerCase())
  if (!matched && name) {
    issues.push(makeIssue(row, schemeName, 'info', 'INVALID_COLOR', `${fieldName}「${name}」不在预设色板中，将作为自定义颜色保留`, { field: fieldName, originalValue: value }))
  }

  return { name: name || '未命名颜色', hex }
}

function validateStepNotes(
  value: unknown,
  row: number,
  schemeName: string,
  issues: ImportIssue[]
): StepNote[] | null {
  if (value === undefined || value === null) {
    issues.push(makeIssue(row, schemeName, 'error', 'MISSING_STEP_NOTES', '工艺步骤 stepNotes 缺失，必须为 StepNote[] 数组', { field: 'stepNotes' }))
    return null
  }

  if (!Array.isArray(value)) {
    issues.push(makeIssue(row, schemeName, 'error', 'MISSING_STEP_NOTES', '工艺步骤 stepNotes 必须为数组', { field: 'stepNotes', originalValue: value }))
    return null
  }

  if (value.length === 0) {
    issues.push(makeIssue(row, schemeName, 'warning', 'EMPTY_STEP_NOTES', '工艺步骤 stepNotes 为空数组，建议至少包含一个步骤', { field: 'stepNotes' }))
    return []
  }

  const steps: StepNote[] = []
  const stepNumbers: number[] = []

  value.forEach((item, i) => {
    if (!isValidStepNoteShape(item)) {
      issues.push(makeIssue(row, schemeName, 'error', 'INVALID_STEP_NOTE', `第 ${i + 1} 个步骤格式无效，必须包含 step(number)、title(string)、note(string)`, { field: `stepNotes[${i}]`, originalValue: item }))
      return
    }

    if (!Number.isInteger(item.step) || item.step <= 0) {
      issues.push(makeIssue(row, schemeName, 'error', 'INVALID_STEP_NOTE', `第 ${i + 1} 个步骤的 step 序号「${item.step}」无效，必须为正整数`, { field: `stepNotes[${i}].step`, originalValue: item.step }))
      return
    }

    if (item.title.trim() === '') {
      issues.push(makeIssue(row, schemeName, 'warning', 'INVALID_STEP_NOTE', `第 ${i + 1} 个步骤的 title 为空`, { field: `stepNotes[${i}].title` }))
    }

    if (item.note.trim() === '') {
      issues.push(makeIssue(row, schemeName, 'warning', 'INVALID_STEP_NOTE', `第 ${i + 1} 个步骤的 note 为空`, { field: `stepNotes[${i}].note` }))
    }

    stepNumbers.push(item.step)
    steps.push({ step: item.step, title: item.title, note: item.note })
  })

  if (steps.length > 0) {
    const seen = new Set<number>()
    const duplicates: number[] = []
    stepNumbers.forEach(n => {
      if (seen.has(n) && !duplicates.includes(n)) duplicates.push(n)
      seen.add(n)
    })

    if (duplicates.length > 0) {
      issues.push(makeIssue(row, schemeName, 'warning', 'STEP_NUMBER_DUPLICATE', `存在重复的步骤序号：${duplicates.join(', ')}`, { field: 'stepNotes', originalValue: duplicates }))
    }

    const sorted = [...stepNumbers].sort((a, b) => a - b)
    const isOutOfOrder = stepNumbers.some((n, i) => n !== sorted[i])
    if (isOutOfOrder && duplicates.length === 0) {
      issues.push(makeIssue(row, schemeName, 'warning', 'STEP_NUMBER_OUT_OF_ORDER', `步骤序号未按升序排列，当前顺序：${stepNumbers.join(' → ')}`, { field: 'stepNotes', originalValue: stepNumbers }))
    }

    if (sorted[0] !== 1) {
      issues.push(makeIssue(row, schemeName, 'info', 'STEP_NUMBER_NOT_START_ONE', `步骤序号未从 1 开始，起始序号为 ${sorted[0]}`, { field: 'stepNotes' }))
    }
  }

  return steps
}

function validateCollection<T>(
  value: unknown,
  validator: (obj: unknown) => obj is T,
  label: string,
  code: ImportIssue['code'],
  row: number,
  schemeName: string,
  issues: ImportIssue[]
): T[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    issues.push(makeIssue(row, schemeName, 'warning', code, `${label}格式无效，应为数组，已忽略该字段`, { originalValue: value }))
    return []
  }
  const valid: T[] = []
  value.forEach((item, i) => {
    if (validator(item)) {
      valid.push(item)
    } else {
      issues.push(makeIssue(row, schemeName, 'warning', code, `${label}第 ${i + 1} 条格式无效，已跳过`, { field: `${label}[${i}]`, originalValue: item }))
    }
  })
  return valid
}

function validateFinalizedSummaryField(
  value: unknown,
  status: SchemeStatus,
  row: number,
  schemeName: string,
  issues: ImportIssue[]
): FinalizedSummary | null {
  if (value === undefined || value === null) {
    if (status === '已定稿') {
      issues.push(makeIssue(row, schemeName, 'error', 'FINALIZED_WITHOUT_SUMMARY', '状态为「已定稿」但定稿摘要 finalizedSummary 缺失，定稿摘要可信度不足', { field: 'finalizedSummary' }))
    }
    return null
  }

  if (!isValidFinalizedSummary(value)) {
    issues.push(makeIssue(row, schemeName, 'warning', 'INVALID_SUMMARY', '定稿摘要 finalizedSummary 结构无效，已置空', { field: 'finalizedSummary', originalValue: value }))
    return null
  }

  return value
}

export interface StrictValidationOutput {
  scheme: PatternScheme | null
  issues: ImportIssue[]
}

function validateSchemeStrict(item: unknown, row: number, existingSchemeIds: Set<string>, existingDisplayIds: Set<string>): StrictValidationOutput {
  const issues: ImportIssue[] = []

  if (!isObjectLike(item)) {
    issues.push(makeIssue(row, `第 ${row + 1} 项`, 'error', 'NOT_OBJECT', '数据项不是有效对象，无法导入'))
    return { scheme: null, issues }
  }

  const o = item

  let displayId = typeof o.id === 'string' ? o.id.trim() : ''
  let schemeId = typeof o.schemeId === 'string' ? o.schemeId.trim() : ''

  if (o.id !== undefined && typeof o.id !== 'string') {
    issues.push(makeIssue(row, '未知方案', 'error', 'MISSING_SCHEME_ID', '展示用 id 必须为字符串', { field: 'id', originalValue: o.id }))
  }
  if (o.schemeId !== undefined && typeof o.schemeId !== 'string') {
    issues.push(makeIssue(row, '未知方案', 'error', 'MISSING_SCHEME_ID', '方案主键 schemeId 必须为字符串', { field: 'schemeId', originalValue: o.schemeId }))
  }

  if (!schemeId && displayId) {
    schemeId = displayId
    issues.push(makeIssue(row, displayId || `第 ${row + 1} 项`, 'warning', 'MISSING_SCHEME_ID', '缺少方案主键 schemeId，已使用展示用 id 作为 schemeId（不建议混用）', { field: 'schemeId', fixedValue: displayId, autoFixed: true }))
  }

  if (!displayId && schemeId) {
    displayId = schemeId
    issues.push(makeIssue(row, schemeId, 'warning', 'MISSING_SCHEME_ID', '缺少展示用 id，已使用 schemeId 作为展示 id', { field: 'id', fixedValue: schemeId, autoFixed: true }))
  }

  if (!schemeId && !displayId) {
    schemeId = generateId()
    displayId = schemeId
    issues.push(makeIssue(row, `第 ${row + 1} 项`, 'warning', 'MISSING_SCHEME_ID', '缺少 id 和 schemeId，已自动生成', { fixedValue: schemeId, autoFixed: true }))
  }

  if (existingSchemeIds.has(schemeId)) {
    issues.push(makeIssue(row, displayId || schemeId, 'error', 'DUPLICATE_SCHEME_ID', `方案主键 schemeId「${schemeId}」在导入文件中重复，该方案将被拒绝`, { field: 'schemeId', originalValue: schemeId }))
    return { scheme: null, issues }
  }
  existingSchemeIds.add(schemeId)

  if (displayId !== schemeId && existingDisplayIds.has(displayId)) {
    issues.push(makeIssue(row, displayId, 'warning', 'DUPLICATE_DISPLAY_ID', `展示用 id「${displayId}」重复，建议保持 id 与 schemeId 一致或确保唯一`, { field: 'id', originalValue: displayId }))
  }
  existingDisplayIds.add(displayId)

  if (o.archiveVersion !== undefined && o.archiveVersion !== ARCHIVE_VERSION_V1) {
    issues.push(makeIssue(row, displayId || schemeId, 'warning', 'INVALID_ARCHIVE_VERSION', `归档版本「${String(o.archiveVersion)}」非当前版本 ${ARCHIVE_VERSION_V1}，已按 v1 兼容读取`, { field: 'archiveVersion', originalValue: o.archiveVersion, fixedValue: ARCHIVE_VERSION_V1, autoFixed: true }))
  } else if (o.archiveVersion === undefined) {
    issues.push(makeIssue(row, displayId || schemeId, 'info', 'LEGACY_VERSION_UPGRADED', '未声明 archiveVersion，已按旧版数据升级为 SchemeArchiveV1', { fixedValue: ARCHIVE_VERSION_V1, autoFixed: true }))
  }

  const name = typeof o.name === 'string' ? o.name.trim() : ''
  const schemeName = name || displayId || schemeId

  if (o.name === undefined) {
    issues.push(makeIssue(row, schemeName, 'error', 'MISSING_NAME', '方案名称 name 缺失', { field: 'name' }))
  } else if (typeof o.name !== 'string') {
    issues.push(makeIssue(row, schemeName, 'error', 'MISSING_NAME', '方案名称 name 必须为字符串', { field: 'name', originalValue: o.name }))
  } else if (name === '') {
    issues.push(makeIssue(row, schemeName, 'warning', 'EMPTY_NAME', '方案名称 name 为空字符串', { field: 'name' }))
  }

  let boxType: string | null = null
  if (o.boxType === undefined) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_BOX_TYPE', '盒型 boxType 缺失', { field: 'boxType' }))
  } else if (!isInArray(o.boxType, BOX_TYPES)) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_BOX_TYPE', `盒型「${String(o.boxType)}」无效，必须为预设盒型之一：${BOX_TYPES.join('、')}`, { field: 'boxType', originalValue: o.boxType }))
  } else {
    boxType = o.boxType
  }

  const mainColor = validateColorField(o.mainColor, '主色 mainColor', row, schemeName, issues)
  const secondaryColor = validateColorField(o.secondaryColor, '辅色 secondaryColor', row, schemeName, issues)

  let lineMethod: LineMethod | null = null
  if (o.lineMethod === undefined) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_LINE_METHOD', '描线方式 lineMethod 缺失', { field: 'lineMethod' }))
  } else if (!isInArray(o.lineMethod, LINE_METHODS)) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_LINE_METHOD', `描线方式「${String(o.lineMethod)}」无效，必须为：${LINE_METHODS.join('、')}`, { field: 'lineMethod', originalValue: o.lineMethod }))
  } else {
    lineMethod = o.lineMethod
  }

  let coatingCount: number | null = null
  if (o.coatingCount === undefined) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_COATING_COUNT', '罩面次数 coatingCount 缺失（允许 null 表示待填写，但必须显式声明）', { field: 'coatingCount' }))
  } else if (o.coatingCount === null) {
    coatingCount = null
  } else if (typeof o.coatingCount !== 'number' || !Number.isFinite(o.coatingCount)) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_COATING_COUNT', `罩面次数「${String(o.coatingCount)}」无效，必须为数字或 null`, { field: 'coatingCount', originalValue: o.coatingCount }))
  } else if (o.coatingCount === 0) {
    issues.push(makeIssue(row, schemeName, 'warning', 'COATING_COUNT_ZERO', '罩面次数为 0，实际制作中至少为 1，建议修正（已按缺失处理为 null）', { field: 'coatingCount', originalValue: 0, fixedValue: null, autoFixed: true }))
    coatingCount = null
  } else if (o.coatingCount < 0) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_COATING_COUNT', `罩面次数不能为负数（${o.coatingCount}）`, { field: 'coatingCount', originalValue: o.coatingCount }))
  } else if (!Number.isInteger(o.coatingCount)) {
    issues.push(makeIssue(row, schemeName, 'warning', 'INVALID_COATING_COUNT', `罩面次数应为整数（${o.coatingCount}），已取整`, { field: 'coatingCount', originalValue: o.coatingCount, fixedValue: Math.round(o.coatingCount), autoFixed: true }))
    coatingCount = Math.round(o.coatingCount)
  } else {
    coatingCount = o.coatingCount
  }

  let durationHours = 4
  if (o.durationHours === undefined) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_DURATION', '预计时长 durationHours 缺失', { field: 'durationHours' }))
  } else if (typeof o.durationHours !== 'number' || !Number.isFinite(o.durationHours) || o.durationHours < 0) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_DURATION', `预计时长「${String(o.durationHours)}」无效，必须为非负数字`, { field: 'durationHours', originalValue: o.durationHours }))
  } else {
    durationHours = o.durationHours
  }

  const targetAudience = typeof o.targetAudience === 'string' ? o.targetAudience : ''
  if (o.targetAudience === undefined) {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_TARGET_AUDIENCE', '适合人群 targetAudience 缺失，已置为空字符串', { field: 'targetAudience', autoFixed: true }))
  } else if (typeof o.targetAudience !== 'string') {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_TARGET_AUDIENCE', '适合人群 targetAudience 必须为字符串，已置空', { field: 'targetAudience', originalValue: o.targetAudience, autoFixed: true }))
  } else if (targetAudience.trim() === '') {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_TARGET_AUDIENCE', '适合人群 targetAudience 为空字符串', { field: 'targetAudience' }))
  }

  const operationReminder = typeof o.operationReminder === 'string' ? o.operationReminder : ''
  if (o.operationReminder === undefined) {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_OPERATION_REMINDER', '操作提醒 operationReminder 缺失，已置空', { field: 'operationReminder', autoFixed: true }))
  } else if (typeof o.operationReminder !== 'string') {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_OPERATION_REMINDER', '操作提醒必须为字符串，已置空', { field: 'operationReminder', autoFixed: true }))
  } else if (operationReminder.trim() === '') {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_OPERATION_REMINDER', '操作提醒 operationReminder 为空字符串', { field: 'operationReminder' }))
  }

  let status: SchemeStatus = '待试配'
  if (o.status === undefined) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_STATUS', '状态 status 缺失', { field: 'status' }))
  } else if (!isInArray(o.status, STATUSES)) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_STATUS', `状态「${String(o.status)}」无效，必须为：${STATUSES.join('、')}`, { field: 'status', originalValue: o.status }))
  } else {
    status = o.status
  }

  const colorDescription = typeof o.colorDescription === 'string' ? o.colorDescription : ''
  if (o.colorDescription === undefined) {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_COLOR_DESCRIPTION', '配色说明 colorDescription 缺失，已置空', { field: 'colorDescription', autoFixed: true }))
  } else if (typeof o.colorDescription !== 'string') {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_COLOR_DESCRIPTION', '配色说明必须为字符串，已置空', { field: 'colorDescription', autoFixed: true }))
  } else if (colorDescription.trim() === '') {
    issues.push(makeIssue(row, schemeName, 'warning', 'MISSING_COLOR_DESCRIPTION', '配色说明 colorDescription 为空字符串', { field: 'colorDescription' }))
  }

  const stepNotes = validateStepNotes(o.stepNotes, row, schemeName, issues)

  let riskLevel: RiskLevel = '中'
  if (o.riskLevel === undefined) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_RISK_LEVEL', '风险等级 riskLevel 缺失', { field: 'riskLevel' }))
  } else if (!isInArray(o.riskLevel, RISK_LEVELS)) {
    issues.push(makeIssue(row, schemeName, 'error', 'INVALID_RISK_LEVEL', `风险等级「${String(o.riskLevel)}」无效，必须为：${RISK_LEVELS.join('、')}`, { field: 'riskLevel', originalValue: o.riskLevel }))
  } else {
    riskLevel = o.riskLevel
  }

  const finalizedSummary = validateFinalizedSummaryField(o.finalizedSummary, status, row, schemeName, issues)

  const reviewRecords = validateCollection<ReviewRecord>(o.reviewRecords, isValidReviewRecord, '评审记录 reviewRecords', 'INVALID_REVIEW_RECORD', row, schemeName, issues)
  const fieldChanges = validateCollection<FieldChange>(o.fieldChanges, isValidFieldChange, '变更记录 fieldChanges', 'INVALID_FIELD_CHANGE', row, schemeName, issues)
  const adjustmentReasons = validateCollection<AdjustmentReason>(o.adjustmentReasons, isValidAdjustmentReason, '调整原因 adjustmentReasons', 'INVALID_ADJUSTMENT_REASON', row, schemeName, issues)
  const adjustmentProgress = validateCollection<AdjustmentProgress>(o.adjustmentProgress, isValidAdjustmentProgress, '调整进展 adjustmentProgress', 'INVALID_ADJUSTMENT_PROGRESS', row, schemeName, issues)

  if (status === '需调整' && adjustmentReasons.length === 0) {
    issues.push(makeIssue(row, schemeName, 'error', 'STATUS_ADJUST_WITHOUT_REASON', '状态为「需调整」但未提供 adjustmentReasons，无法追溯调整原因', { field: 'adjustmentReasons' }))
  }

  const now = Date.now()
  const createdAt = typeof o.createdAt === 'number' && o.createdAt > 0 ? o.createdAt : now
  const updatedAt = typeof o.updatedAt === 'number' && o.updatedAt > 0 ? o.updatedAt : now

  const hasBlockingError = issues.some(i => i.severity === 'error')

  if (hasBlockingError && (
    boxType === null ||
    mainColor === null ||
    secondaryColor === null ||
    lineMethod === null ||
    stepNotes === null ||
    name === ''
  )) {
    return { scheme: null, issues }
  }

  const scheme: PatternScheme = {
    id: displayId,
    schemeId,
    archiveVersion: ARCHIVE_VERSION_V1,
    name: name || `方案${row + 1}`,
    boxType: boxType || BOX_TYPES[0],
    mainColor: mainColor || COLORS[0],
    secondaryColor: secondaryColor || COLORS[3],
    lineMethod: lineMethod || '描金',
    coatingCount,
    durationHours,
    targetAudience,
    operationReminder,
    status,
    colorDescription,
    stepNotes: stepNotes || [],
    riskLevel,
    createdAt,
    updatedAt,
    reviewRecords,
    fieldChanges,
    adjustmentReasons,
    adjustmentProgress,
    finalizedSummary,
    importWarnings: issues.filter(i => i.severity !== 'error')
  }

  return { scheme, issues }
}

export function loadSchemes(): PatternScheme[] {
  try {
    const data = sessionStorage.getItem(STORAGE_KEY)
    if (data) {
      const parsed = JSON.parse(data)
      if (Array.isArray(parsed)) {
        const existingSchemeIds = new Set<string>()
        const existingDisplayIds = new Set<string>()
        const schemes: PatternScheme[] = []
        parsed.forEach((item, i) => {
          const { scheme } = validateSchemeStrict(item, i, existingSchemeIds, existingDisplayIds)
          if (scheme) schemes.push(scheme)
        })
        return schemes
      }
    }
  } catch (e) {
    console.error('Failed to load schemes from storage:', e)
  }
  return []
}

export function saveSchemes(schemes: PatternScheme[]): void {
  try {
    const serializable = schemes.map(s => ({
      ...s,
      archiveVersion: ARCHIVE_VERSION_V1 as ArchiveVersion
    }))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(serializable))
  } catch (e) {
    console.error('Failed to save schemes to storage:', e)
  }
}

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8)
}

export function exportToJson(schemes: PatternScheme[]): void {
  const data = schemes.map(s => ({
    ...s,
    archiveVersion: ARCHIVE_VERSION_V1,
    importWarnings: undefined
  }))
  const dataStr = JSON.stringify(data, null, 2)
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

export function importFromJson(file: File): Promise<ImportResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string
        let data: unknown
        try {
          data = JSON.parse(content)
        } catch {
          reject(new Error('JSON 解析失败，请检查文件格式是否正确'))
          return
        }

        if (!Array.isArray(data)) {
          reject(new Error('JSON 文件格式不正确，根节点应该是数组'))
          return
        }

        if (data.length === 0) {
          reject(new Error('JSON 文件中没有方案数据'))
          return
        }

        const allIssues: ImportIssue[] = []
        const schemes: PatternScheme[] = []
        const existingSchemeIds = new Set<string>()
        const existingDisplayIds = new Set<string>()
        let rejectedCount = 0

        data.forEach((item, index) => {
          const { scheme, issues } = validateSchemeStrict(item, index, existingSchemeIds, existingDisplayIds)
          allIssues.push(...issues)
          if (scheme) {
            schemes.push(scheme)
          } else {
            rejectedCount++
          }
        })

        const errorCount = allIssues.filter(i => i.severity === 'error').length
        const warningCount = allIssues.filter(i => i.severity === 'warning').length
        const infoCount = allIssues.filter(i => i.severity === 'info').length

        resolve({
          schemes,
          issues: allIssues,
          errorCount,
          warningCount,
          infoCount,
          rejectedCount,
          acceptedCount: schemes.length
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
  if (!isObjectLike(obj)) return false
  return (
    typeof obj.id === 'string' &&
    typeof obj.timestamp === 'number' &&
    isInArray(obj.result, TEST_RESULTS) &&
    typeof obj.executor === 'string' &&
    (obj.actualHours === null || typeof obj.actualHours === 'number') &&
    typeof obj.issues === 'string' &&
    typeof obj.suggestions === 'string' &&
    isInArray(obj.statusBefore, EXECUTION_STATUSES) &&
    isInArray(obj.statusAfter, EXECUTION_STATUSES)
  )
}

function validateExecutionOrder(obj: unknown, index: number): ExecutionOrder {
  const o = (isObjectLike(obj) ? obj : {}) as Record<string, unknown>
  const now = Date.now()

  const schemeId = typeof o.schemeId === 'string' && o.schemeId ? o.schemeId : ''
  const schemeName = typeof o.schemeName === 'string' ? o.schemeName : `试制任务${index + 1}`
  const status: ExecutionStatus = isInArray(o.status, EXECUTION_STATUSES) ? o.status : '待执行'
  const boxType = isInArray(o.boxType, BOX_TYPES) ? o.boxType : BOX_TYPES[0]
  const mainColor = isValidColorInfoShape(o.mainColor) ? o.mainColor : COLORS[0]
  const secondaryColor = isValidColorInfoShape(o.secondaryColor) ? o.secondaryColor : COLORS[3]
  const lineMethod = isInArray(o.lineMethod, LINE_METHODS) ? o.lineMethod : '描金'

  let coatingCount: number | null = null
  if (typeof o.coatingCount === 'number' && o.coatingCount > 0) {
    coatingCount = o.coatingCount
  } else if (o.coatingCount === 0) {
    coatingCount = null
  }

  const durationHours = typeof o.durationHours === 'number' && o.durationHours >= 0 ? o.durationHours : 4
  const targetAudience = typeof o.targetAudience === 'string' ? o.targetAudience : ''
  const operationReminder = typeof o.operationReminder === 'string' ? o.operationReminder : ''
  const colorDescription = typeof o.colorDescription === 'string' ? o.colorDescription : ''
  const riskLevel = isInArray(o.riskLevel, RISK_LEVELS) ? o.riskLevel : '中'

  let stepNotes: StepNote[] = []
  if (Array.isArray(o.stepNotes) && o.stepNotes.length > 0) {
    stepNotes = o.stepNotes
      .map(s => isValidStepNoteShape(s) ? s : null)
      .filter((s): s is StepNote => s !== null)
  }

  const testRecords = Array.isArray(o.testRecords) ? o.testRecords.filter(isValidTestRecord) : []
  const missingInfo = Array.isArray(o.missingInfo) && o.missingInfo.every(m => typeof m === 'string') ? o.missingInfo : []
  const missingInfoSnapshotAt = typeof o.missingInfoSnapshotAt === 'number' ? o.missingInfoSnapshotAt : (typeof o.createdAt === 'number' ? o.createdAt : now)
  const adjustmentReasons = Array.isArray(o.adjustmentReasons) ? o.adjustmentReasons.filter(isValidAdjustmentReason) : []
  const adjustmentProgress = Array.isArray(o.adjustmentProgress) ? o.adjustmentProgress.filter(isValidAdjustmentProgress) : []
  const currentExecutor = typeof o.currentExecutor === 'string' ? o.currentExecutor : null
  const totalActualHours = typeof o.totalActualHours === 'number' && o.totalActualHours >= 0 ? o.totalActualHours : 0

  const schemeSnapshot = isObjectLike(o.schemeSnapshot) ? (o.schemeSnapshot as unknown as PatternScheme) : null

  return {
    id: typeof o.id === 'string' && o.id ? o.id : generateId(),
    snapshotVersion: EXECUTION_SNAPSHOT_VERSION_V1,
    schemeId,
    schemeSnapshot,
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
    missingInfoSnapshotAt,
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
    const serializable = orders.map(o => ({
      ...o,
      snapshotVersion: EXECUTION_SNAPSHOT_VERSION_V1
    }))
    sessionStorage.setItem(EXECUTION_STORAGE_KEY, JSON.stringify(serializable))
  } catch (e) {
    console.error('Failed to save execution orders to storage:', e)
  }
}
