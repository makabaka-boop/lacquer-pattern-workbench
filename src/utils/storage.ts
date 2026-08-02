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

// 严格的十六进制色值校验：必须是 #RGB / #RRGGBB。空字符串、缺 # 或非法字符都视为无效。
function isValidHex(hex: unknown): hex is string {
  return typeof hex === 'string' && /^#([a-f\d]{3}|[a-f\d]{6})$/i.test(hex.trim())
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

function validateReviewRecords(arr: unknown, schemeName: string, issues: string[]): ReviewRecord[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined) issues.push(`方案「${schemeName}」：评审记录格式无效，已重置`)
    return []
  }
  const valid: ReviewRecord[] = []
  arr.forEach((item, i) => {
    if (isValidReviewRecord(item)) {
      valid.push(item)
    } else {
      issues.push(`方案「${schemeName}」：第 ${i + 1} 条评审记录无效，已跳过`)
    }
  })
  return valid
}

function validateFieldChanges(arr: unknown, schemeName: string, issues: string[]): FieldChange[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined) issues.push(`方案「${schemeName}」：变更记录格式无效，已重置`)
    return []
  }
  const valid: FieldChange[] = []
  arr.forEach((item, i) => {
    if (isValidFieldChange(item)) {
      valid.push(item)
    } else {
      issues.push(`方案「${schemeName}」：第 ${i + 1} 条变更记录无效，已跳过`)
    }
  })
  return valid
}

function validateAdjustmentReasons(arr: unknown, schemeName: string, issues: string[]): AdjustmentReason[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined) issues.push(`方案「${schemeName}」：调整原因格式无效，已重置`)
    return []
  }
  const valid: AdjustmentReason[] = []
  arr.forEach((item, i) => {
    if (isValidAdjustmentReason(item)) {
      valid.push(item)
    } else {
      issues.push(`方案「${schemeName}」：第 ${i + 1} 条调整原因无效，已跳过`)
    }
  })
  return valid
}

function validateAdjustmentProgress(arr: unknown, schemeName: string, issues: string[]): AdjustmentProgress[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined) issues.push(`方案「${schemeName}」：调整进展格式无效，已重置`)
    return []
  }
  const valid: AdjustmentProgress[] = []
  arr.forEach((item, i) => {
    if (isValidAdjustmentProgress(item)) {
      valid.push(item)
    } else {
      issues.push(`方案「${schemeName}」：第 ${i + 1} 条调整进展无效，已跳过`)
    }
  })
  return valid
}

function validateFinalizedSummary(obj: unknown, schemeName: string, issues: string[]): FinalizedSummary | null {
  if (obj === null || obj === undefined) return null
  if (isValidFinalizedSummary(obj)) return obj
  issues.push(`方案「${schemeName}」：定稿摘要格式无效，已重置`)
  return null
}

function validateScheme(obj: unknown, index: number): { scheme: PatternScheme; issues: string[] } {
  const issues: string[] = []
  const o = (obj || {}) as Record<string, unknown>

  if (!obj || typeof obj !== 'object') {
    issues.push(`第 ${index + 1} 项：不是有效的对象`)
  }

  const name = typeof o.name === 'string' ? o.name : ''
  if (!name) {
    issues.push(`第 ${index + 1} 项：缺少方案名称，已自动填写`)
  }

  const boxType = isInArray(o.boxType, BOX_TYPES) ? o.boxType : BOX_TYPES[0]
  if (!isInArray(o.boxType, BOX_TYPES)) {
    issues.push(`第 ${index + 1} 项：盒型「${o.boxType}」无效，已自动修正为「${boxType}」`)
  }

  const mainColor = isValidColorInfo(o.mainColor)
    ? o.mainColor
    : (COLORS.find(c => c.name === (o.mainColor as ColorInfo)?.name) || COLORS[0])
  if (!isValidColorInfo(o.mainColor)) {
    issues.push(`第 ${index + 1} 项：主色格式无效，已自动修正`)
  }

  const secondaryColor = isValidColorInfo(o.secondaryColor)
    ? o.secondaryColor
    : (COLORS.find(c => c.name === (o.secondaryColor as ColorInfo)?.name) || COLORS[3])
  if (!isValidColorInfo(o.secondaryColor)) {
    issues.push(`第 ${index + 1} 项：辅色格式无效，已自动修正`)
  }

  const lineMethod = isInArray(o.lineMethod, LINE_METHODS) ? o.lineMethod : '描金'
  if (!isInArray(o.lineMethod, LINE_METHODS)) {
    issues.push(`第 ${index + 1} 项：描线方式无效，已自动修正为「描金」`)
  }

  const coatingCount = typeof o.coatingCount === 'number' && o.coatingCount >= 0
    ? o.coatingCount
    : (o.coatingCount === null ? null : null)

  const durationHours = typeof o.durationHours === 'number' && o.durationHours >= 0 ? o.durationHours : 4
  if (!(typeof o.durationHours === 'number' && o.durationHours >= 0)) {
    issues.push(`第 ${index + 1} 项：时长无效，已自动修正为 4 小时`)
  }

  const targetAudience = typeof o.targetAudience === 'string' ? o.targetAudience : ''
  const operationReminder = typeof o.operationReminder === 'string' ? o.operationReminder : ''

  const status = isInArray(o.status, STATUSES) ? o.status : '待试配'
  if (!isInArray(o.status, STATUSES)) {
    issues.push(`第 ${index + 1} 项：状态无效，已自动修正为「待试配」`)
  }

  const colorDescription = typeof o.colorDescription === 'string' ? o.colorDescription : ''

  let stepNotes: StepNote[] = [{ step: 1, title: '制胎', note: '' }]
  if (Array.isArray(o.stepNotes) && o.stepNotes.length > 0) {
    stepNotes = o.stepNotes
      .map((s, i) => {
        if (isValidStepNote(s)) return s
        return { step: i + 1, title: `步骤${i + 1}`, note: '' }
      })
      .filter((s): s is StepNote => s !== null)
    if (stepNotes.length !== o.stepNotes.length) {
      issues.push(`第 ${index + 1} 项：部分步骤格式无效，已自动修正`)
    }
  } else {
    issues.push(`第 ${index + 1} 项：步骤为空，已自动添加默认步骤`)
  }

  const riskLevel = isInArray(o.riskLevel, RISK_LEVELS) ? o.riskLevel : '中'
  if (!isInArray(o.riskLevel, RISK_LEVELS)) {
    issues.push(`第 ${index + 1} 项：风险等级无效，已自动修正为「中」`)
  }

  const now = Date.now()
  const schemeNameForLog = name || `方案${index + 1}`

  const reviewRecords = validateReviewRecords(o.reviewRecords, schemeNameForLog, issues)
  const fieldChanges = validateFieldChanges(o.fieldChanges, schemeNameForLog, issues)
  const adjustmentReasons = validateAdjustmentReasons(o.adjustmentReasons, schemeNameForLog, issues)
  const adjustmentProgress = validateAdjustmentProgress(o.adjustmentProgress, schemeNameForLog, issues)
  const finalizedSummary = validateFinalizedSummary(o.finalizedSummary, schemeNameForLog, issues)

  const scheme: PatternScheme = {
    id: typeof o.id === 'string' && o.id ? o.id : generateId(),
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

  return { scheme, issues }
}

export function loadSchemes(): PatternScheme[] {
  try {
    const data = sessionStorage.getItem(STORAGE_KEY)
    if (data) {
      const parsed = JSON.parse(data)
      if (Array.isArray(parsed)) {
        const validated = parsed.map((item, i) => validateScheme(item, i).scheme)
        return validated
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

export function exportToJson(schemes: PatternScheme[]): void {
  // 归档格式遵循《漆艺方案归档/API v1》：主键字段名为 schemeId，不导出运行时展示用 id，避免二者混用。
  const archive = schemes.map(({ id, ...rest }) => ({ schemeId: id, ...rest }))
  const dataStr = JSON.stringify(archive, null, 2)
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

// 《漆艺方案归档/API v1》要求的持久化字段。出现契约外/旧版本字段名时提示，避免旧数据被静默忽略。
const KNOWN_SCHEME_FIELDS = new Set<string>([
  'schemeId', 'name', 'boxType', 'mainColor', 'secondaryColor', 'lineMethod',
  'coatingCount', 'durationHours', 'targetAudience', 'operationReminder',
  'status', 'colorDescription', 'stepNotes', 'riskLevel', 'createdAt', 'updatedAt',
  'reviewRecords', 'fieldChanges', 'adjustmentReasons', 'adjustmentProgress', 'finalizedSummary',
  '__schemaVersion'
])

// 常见旧版本字段名 → v1 字段名的迁移映射，用于给出可读的迁移提示。
const LEGACY_FIELD_HINTS: Record<string, string> = {
  schemeName: 'name',
  patternName: 'name',
  box: 'boxType',
  boxStyle: 'boxType',
  primaryColor: 'mainColor',
  color: 'mainColor',
  subColor: 'secondaryColor',
  accentColor: 'secondaryColor',
  outline: 'lineMethod',
  lineStyle: 'lineMethod',
  coating: 'coatingCount',
  coatingTimes: 'coatingCount',
  duration: 'durationHours',
  hours: 'durationHours',
  audience: 'targetAudience',
  reminder: 'operationReminder',
  notes: 'operationReminder',
  steps: 'stepNotes',
  stepList: 'stepNotes',
  risk: 'riskLevel',
  summary: 'finalizedSummary'
}

function pushIssue(
  issues: ImportIssue[],
  index: number,
  schemeName: string,
  field: string,
  severity: ImportIssue['severity'],
  action: ImportIssue['action'],
  message: string
): void {
  issues.push({ index, schemeName, field, severity, action, message })
}

// 严格校验单个导入方案。契约级错误 → 返回 null（拒收，不静默修正）；
// 可安全修正的 → 记 warning；仅缺失的 → 记 info。所有处理都会落到 issues。
function validateSchemeForImport(
  obj: unknown,
  index: number,
  issues: ImportIssue[]
): PatternScheme | null {
  const label = `第 ${index + 1} 项`

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    pushIssue(issues, index, label, '根节点', 'error', 'rejected', `${label}：不是有效的方案对象，已拒收`)
    return null
  }
  const o = obj as Record<string, unknown>

  // schemeId 主键：契约要求存在且非空，且不得与展示用 id 混用。缺失即拒收，不再自动补键。
  const rawSchemeId = o.schemeId
  const rawId = o.id
  if (typeof rawSchemeId !== 'string' || !rawSchemeId.trim()) {
    if (typeof rawId === 'string' && rawId.trim()) {
      pushIssue(issues, index, label, 'schemeId', 'error', 'rejected',
        `${label}：缺少方案主键 schemeId（检测到展示用 id「${rawId}」，二者不可混用），已拒收`)
    } else {
      pushIssue(issues, index, label, 'schemeId', 'error', 'rejected', `${label}：缺少方案主键 schemeId，已拒收`)
    }
    return null
  }
  const schemeId = rawSchemeId.trim()

  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : ''
  const schemeLabel = name || schemeId

  // 旧版本 / 契约外字段名检测——不静默丢弃，明确提示需迁移。
  Object.keys(o).forEach(key => {
    if (KNOWN_SCHEME_FIELDS.has(key)) return
    if (key === 'id') {
      pushIssue(issues, index, schemeLabel, 'id', 'warning', 'flagged',
        `${label}「${schemeLabel}」：归档对象包含展示用 id「${String(o.id)}」，与主键 schemeId 不可混用，导入时已忽略 id`)
      return
    }
    const target = LEGACY_FIELD_HINTS[key]
    if (target) {
      pushIssue(issues, index, schemeLabel, key, 'warning', 'flagged',
        `${label}「${schemeLabel}」：检测到旧版本字段「${key}」，v1 已改名为「${target}」，其值未被采用，请迁移后重新导入`)
    } else {
      pushIssue(issues, index, schemeLabel, key, 'warning', 'flagged',
        `${label}「${schemeLabel}」：包含契约外字段「${key}」，已忽略`)
    }
  })

  if (!name) {
    pushIssue(issues, index, schemeLabel, 'name', 'error', 'rejected', `${label}：缺少方案名称 name，已拒收`)
    return null
  }

  // 盒型：非法值拒收（区别于原来的静默改成第一个盒型）。
  if (!isInArray(o.boxType, BOX_TYPES)) {
    pushIssue(issues, index, schemeLabel, 'boxType', 'error', 'rejected',
      `${label}「${schemeLabel}」：盒型「${String(o.boxType)}」不在允许列表内，已拒收`)
    return null
  }
  const boxType = o.boxType

  // 颜色：统一为 { name, hex }，hex 必须是合法十六进制。空字符串色值不再被静默接受。
  const mainColor = validateImportColor(o.mainColor, '主色', index, schemeLabel, issues)
  if (!mainColor) return null
  const secondaryColor = validateImportColor(o.secondaryColor, '辅色', index, schemeLabel, issues)
  if (!secondaryColor) return null

  if (!isInArray(o.lineMethod, LINE_METHODS)) {
    pushIssue(issues, index, schemeLabel, 'lineMethod', 'error', 'rejected',
      `${label}「${schemeLabel}」：描线方式「${String(o.lineMethod)}」无效，已拒收`)
    return null
  }
  const lineMethod = o.lineMethod

  // coatingCount：合法值是正整数或 null（明确未填）。0 不再被当作有效罩面次数静默保留；
  // 其它非法类型（字符串、负数、NaN）拒收，避免静默改写为 null 后污染检查提醒。
  let coatingCount: number | null
  if (o.coatingCount === null || o.coatingCount === undefined) {
    coatingCount = null
    pushIssue(issues, index, schemeLabel, 'coatingCount', 'info', 'flagged',
      `${label}「${schemeLabel}」：罩面次数 coatingCount 未填写（null），已按缺失字段记录，将在检查提醒中暴露`)
  } else if (typeof o.coatingCount === 'number' && Number.isInteger(o.coatingCount) && o.coatingCount > 0) {
    coatingCount = o.coatingCount
  } else if (o.coatingCount === 0) {
    pushIssue(issues, index, schemeLabel, 'coatingCount', 'error', 'rejected',
      `${label}「${schemeLabel}」：罩面次数 coatingCount=0 无效（应为正整数或 null 表示未填），已拒收`)
    return null
  } else {
    pushIssue(issues, index, schemeLabel, 'coatingCount', 'error', 'rejected',
      `${label}「${schemeLabel}」：罩面次数「${String(o.coatingCount)}」类型无效，已拒收`)
    return null
  }

  let durationHours = 4
  if (typeof o.durationHours === 'number' && o.durationHours >= 0) {
    durationHours = o.durationHours
  } else {
    pushIssue(issues, index, schemeLabel, 'durationHours', 'error', 'rejected',
      `${label}「${schemeLabel}」：预计时长「${String(o.durationHours)}」无效，已拒收`)
    return null
  }

  if (!isInArray(o.status, STATUSES)) {
    pushIssue(issues, index, schemeLabel, 'status', 'error', 'rejected',
      `${label}「${schemeLabel}」：状态「${String(o.status)}」无效，已拒收`)
    return null
  }
  const status = o.status

  const targetAudience = typeof o.targetAudience === 'string' ? o.targetAudience : ''
  if (typeof o.targetAudience !== 'string') {
    pushIssue(issues, index, schemeLabel, 'targetAudience', 'info', 'flagged',
      `${label}「${schemeLabel}」：适合人群 targetAudience 缺失，已记录为待补充`)
  }
  const operationReminder = typeof o.operationReminder === 'string' ? o.operationReminder : ''
  if (typeof o.operationReminder !== 'string') {
    pushIssue(issues, index, schemeLabel, 'operationReminder', 'info', 'flagged',
      `${label}「${schemeLabel}」：操作提醒 operationReminder 缺失，已记录为待补充`)
  }
  const colorDescription = typeof o.colorDescription === 'string' ? o.colorDescription : ''
  if (typeof o.colorDescription !== 'string') {
    pushIssue(issues, index, schemeLabel, 'colorDescription', 'info', 'flagged',
      `${label}「${schemeLabel}」：配色说明 colorDescription 缺失，已记录为待补充`)
  }

  // 工艺步骤：契约要求 stepNotes: StepNote[]。非数组或空数组拒收；
  // 步骤内容非法拒收；序号乱序按 1..n 规整并记 warning（不静默改写）。
  if (!Array.isArray(o.stepNotes) || o.stepNotes.length === 0) {
    pushIssue(issues, index, schemeLabel, 'stepNotes', 'error', 'rejected',
      `${label}「${schemeLabel}」：工艺步骤 stepNotes 为空或格式不是数组，已拒收`)
    return null
  }
  let stepInvalid = false
  const rawSteps = o.stepNotes.map((s, i) => {
    if (!isValidStepNote(s)) {
      stepInvalid = true
      pushIssue(issues, index, schemeLabel, 'stepNotes', 'error', 'rejected',
        `${label}「${schemeLabel}」：第 ${i + 1} 条工艺步骤格式无效，已拒收`)
      return null
    }
    return s
  })
  if (stepInvalid) return null
  const validSteps = rawSteps as StepNote[]
  const orderBroken = validSteps.some((s, i) => s.step !== i + 1)
  const stepNotes = orderBroken
    ? validSteps.map((s, i) => ({ ...s, step: i + 1 }))
    : validSteps.map(s => ({ ...s }))
  if (orderBroken) {
    pushIssue(issues, index, schemeLabel, 'stepNotes', 'warning', 'corrected',
      `${label}「${schemeLabel}」：工艺步骤序号乱序（原序号 ${validSteps.map(s => s.step).join(',')}），已按 1..${validSteps.length} 规整`)
  }

  if (!isInArray(o.riskLevel, RISK_LEVELS)) {
    pushIssue(issues, index, schemeLabel, 'riskLevel', 'error', 'rejected',
      `${label}「${schemeLabel}」：风险等级「${String(o.riskLevel)}」无效，已拒收`)
    return null
  }
  const riskLevel = o.riskLevel

  const now = Date.now()

  const reviewRecords = validateReviewRecords(o.reviewRecords, schemeLabel, [])
  const fieldChanges = validateFieldChanges(o.fieldChanges, schemeLabel, [])
  const adjustmentReasons = validateAdjustmentReasons(o.adjustmentReasons, schemeLabel, [])
  const adjustmentProgress = validateAdjustmentProgress(o.adjustmentProgress, schemeLabel, [])

  // 定稿摘要：已定稿方案摘要缺失/损坏不再静默重置为 null（会伪装成"可信定稿"）。
  // 摘要存在但格式非法 → 拒收；已定稿但摘要缺失 → 拒收，要求补齐后再导入。
  let finalizedSummary: FinalizedSummary | null = null
  if (o.finalizedSummary !== null && o.finalizedSummary !== undefined) {
    if (isValidFinalizedSummary(o.finalizedSummary)) {
      finalizedSummary = o.finalizedSummary
    } else {
      pushIssue(issues, index, schemeLabel, 'finalizedSummary', 'error', 'rejected',
        `${label}「${schemeLabel}」：定稿摘要格式无效，已拒收（不可作为可信定稿摘要保留）`)
      return null
    }
  }
  if (status === '已定稿' && !finalizedSummary) {
    pushIssue(issues, index, schemeLabel, 'finalizedSummary', 'error', 'rejected',
      `${label}「${schemeLabel}」：状态为「已定稿」但缺少定稿摘要 finalizedSummary，已拒收`)
    return null
  }
  if (status === '已定稿' && coatingCount === null) {
    pushIssue(issues, index, schemeLabel, 'coatingCount', 'error', 'rejected',
      `${label}「${schemeLabel}」：状态为「已定稿」但罩面次数未填写，已拒收`)
    return null
  }

  const scheme: PatternScheme = {
    id: schemeId,
    name,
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

function validateImportColor(
  value: unknown,
  fieldLabel: string,
  index: number,
  schemeLabel: string,
  issues: ImportIssue[]
): ColorInfo | null {
  const label = `第 ${index + 1} 项`
  if (!value || typeof value !== 'object') {
    pushIssue(issues, index, schemeLabel, fieldLabel, 'error', 'rejected',
      `${label}「${schemeLabel}」：${fieldLabel}格式无效（应为 { name, hex }），已拒收`)
    return null
  }
  const c = value as Record<string, unknown>
  if (typeof c.name !== 'string' || !c.name.trim()) {
    pushIssue(issues, index, schemeLabel, fieldLabel, 'error', 'rejected',
      `${label}「${schemeLabel}」：${fieldLabel}缺少颜色名称 name，已拒收`)
    return null
  }
  if (!isValidHex(c.hex)) {
    pushIssue(issues, index, schemeLabel, fieldLabel, 'error', 'rejected',
      `${label}「${schemeLabel}」：${fieldLabel}色值「${String(c.hex)}」无效（空值或非十六进制），已拒收`)
    return null
  }
  return { name: c.name.trim(), hex: (c.hex as string).trim() }
}

// 按《漆艺方案归档/API v1》严格校验导入批次，返回结构化报告（含被拒收项与重复主键统计）。
export function validateImportBatch(data: unknown): ImportReport {
  const issues: ImportIssue[] = []
  if (!Array.isArray(data)) {
    return { schemes: [], issues, totalInput: 0, importedCount: 0, rejectedCount: 0 }
  }

  const schemes: PatternScheme[] = []
  const seenIds = new Map<string, number>()

  data.forEach((item, index) => {
    const scheme = validateSchemeForImport(item, index, issues)
    if (!scheme) return
    // 重复主键 schemeId：契约要求唯一，重复项拒收而非静默覆盖或改键。
    const firstIndex = seenIds.get(scheme.id)
    if (firstIndex !== undefined) {
      pushIssue(issues, index, scheme.name, 'schemeId', 'error', 'rejected',
        `第 ${index + 1} 项「${scheme.name}」：方案主键 schemeId「${scheme.id}」与第 ${firstIndex + 1} 项重复，已拒收`)
      return
    }
    seenIds.set(scheme.id, index)
    schemes.push(scheme)
  })

  const rejectedCount = data.length - schemes.length
  return {
    schemes,
    issues,
    totalInput: data.length,
    importedCount: schemes.length,
    rejectedCount
  }
}

export function importFromJson(file: File): Promise<ImportReport> {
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
          reject(new Error('JSON 文件格式不正确，根节点应该是数组'))
          return
        }

        if (data.length === 0) {
          reject(new Error('JSON 文件中没有方案数据'))
          return
        }

        resolve(validateImportBatch(data))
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
  const coatingCount = typeof o.coatingCount === 'number' && o.coatingCount >= 0 ? o.coatingCount : null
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
    supersededAt: typeof o.supersededAt === 'number' && o.supersededAt > 0 ? o.supersededAt : null,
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
