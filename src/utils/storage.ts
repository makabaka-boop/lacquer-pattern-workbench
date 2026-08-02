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
  ImportIssueSeverity,
  ImportValidationResult,
  SchemaVersion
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

const HEX_COLOR_REGEX = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/

const LEGACY_FIELD_MAP: Record<string, string> = {
  'color': 'mainColor',
  'primaryColor': 'mainColor',
  'secondary_color': 'secondaryColor',
  'steps': 'stepNotes',
  'coating_count': 'coatingCount',
  'duration_hours': 'durationHours',
  'target_audience': 'targetAudience',
  'operation_reminder': 'operationReminder',
  'color_description': 'colorDescription',
  'risk_level': 'riskLevel',
  'review_records': 'reviewRecords',
  'field_changes': 'fieldChanges',
  'adjustment_reasons': 'adjustmentReasons',
  'adjustment_progress': 'adjustmentProgress',
  'finalized_summary': 'finalizedSummary',
  'created_at': 'createdAt',
  'updated_at': 'updatedAt'
}

const KNOWN_FIELDS = new Set([
  'id', 'schemeId', 'name', 'boxType', 'mainColor', 'secondaryColor',
  'lineMethod', 'coatingCount', 'durationHours', 'targetAudience',
  'operationReminder', 'status', 'colorDescription', 'stepNotes', 'riskLevel',
  'createdAt', 'updatedAt', 'reviewRecords', 'fieldChanges',
  'adjustmentReasons', 'adjustmentProgress', 'finalizedSummary',
  'color', 'primaryColor', 'secondary_color', 'steps', 'coating_count',
  'duration_hours', 'target_audience', 'operation_reminder',
  'color_description', 'risk_level', 'review_records', 'field_changes',
  'adjustment_reasons', 'adjustment_progress', 'finalized_summary',
  'created_at', 'updated_at'
])

function createIssue(
  severity: ImportIssueSeverity,
  schemeIndex: number,
  schemeName: string,
  field: string,
  message: string,
  action: ImportIssue['action'],
  originalValue?: string,
  correctedValue?: string
): ImportIssue {
  return {
    id: `issue_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
    severity,
    schemeIndex,
    schemeName,
    field,
    message,
    action,
    originalValue,
    correctedValue
  }
}

function isValidHex(hex: string): boolean {
  return HEX_COLOR_REGEX.test(hex)
}

function parseColorStrict(obj: unknown): { color: ColorInfo | null; issues: ImportIssue[] } {
  if (!obj || typeof obj !== 'object') {
    return { color: null, issues: [] }
  }
  const c = obj as Record<string, unknown>
  const issues: ImportIssue[] = []

  if (typeof c.name !== 'string' || c.name.trim() === '') {
    return { color: null, issues: [] }
  }
  if (typeof c.hex !== 'string' || c.hex.trim() === '') {
    return { color: null, issues: [] }
  }
  if (!isValidHex(c.hex)) {
    return { color: null, issues: [] }
  }

  return { color: { name: c.name, hex: c.hex }, issues }
}

function findColorByName(name: string): ColorInfo | undefined {
  return COLORS.find(c => c.name === name)
}

function isInArray<T>(value: unknown, arr: readonly T[]): value is T {
  return arr.includes(value as T)
}

function isValidStepNote(obj: unknown): obj is StepNote {
  if (!obj || typeof obj !== 'object') return false
  const s = obj as Record<string, unknown>
  return typeof s.step === 'number' && typeof s.title === 'string' && typeof s.note === 'string'
}

function validateStepNotes(
  rawSteps: unknown,
  schemeIndex: number,
  schemeName: string,
  issues: ImportIssue[]
): StepNote[] {
  if (!Array.isArray(rawSteps)) {
    if (rawSteps !== undefined && rawSteps !== null) {
      issues.push(createIssue('warning', schemeIndex, schemeName, 'stepNotes',
        '工艺步骤格式无效，不是数组，已重置为默认步骤', 'corrected',
        typeof rawSteps, '默认步骤'))
    } else {
      issues.push(createIssue('warning', schemeIndex, schemeName, 'stepNotes',
        '缺少工艺步骤 stepNotes，已自动添加默认步骤', 'corrected',
        'undefined', '默认步骤'))
    }
    return [{ step: 1, title: '制胎', note: '' }]
  }

  if (rawSteps.length === 0) {
    issues.push(createIssue('warning', schemeIndex, schemeName, 'stepNotes',
      '工艺步骤为空数组，已自动添加默认步骤', 'corrected',
      '[]', '默认步骤'))
    return [{ step: 1, title: '制胎', note: '' }]
  }

  const validated: StepNote[] = []
  let hasInvalidStep = false
  let hasEmptyTitle = false
  let hasEmptyNote = false

  rawSteps.forEach((s, i) => {
    if (isValidStepNote(s)) {
      validated.push({ ...s })
      if (!s.title.trim()) hasEmptyTitle = true
      if (!s.note.trim()) hasEmptyNote = true
    } else {
      hasInvalidStep = true
      validated.push({ step: i + 1, title: `步骤${i + 1}`, note: '' })
    }
  })

  if (hasInvalidStep) {
    issues.push(createIssue('warning', schemeIndex, schemeName, 'stepNotes',
      `第 ${schemeIndex + 1} 项：部分步骤格式无效，已自动补全`, 'corrected'))
  }

  const stepNumbers = validated.map(s => s.step)
  const expectedSequence = Array.from({ length: validated.length }, (_, i) => i + 1)
  const isOutOfOrder = stepNumbers.some((n, i) => n !== expectedSequence[i])
  const hasDuplicates = new Set(stepNumbers).size !== stepNumbers.length
  const hasNegativeOrZero = stepNumbers.some(n => n <= 0)

  if (isOutOfOrder || hasDuplicates || hasNegativeOrZero) {
    issues.push(createIssue('error', schemeIndex, schemeName, 'stepNotes',
      `步骤序号乱序：当前序号 [${stepNumbers.join(', ')}]，应为 [${expectedSequence.join(', ')}]，已重新排序`,
      'corrected',
      `[${stepNumbers.join(', ')}]`,
      `[${expectedSequence.join(', ')}]`
    ))
    validated.forEach((s, i) => {
      s.step = i + 1
    })
  }

  if (hasEmptyTitle) {
    issues.push(createIssue('warning', schemeIndex, schemeName, 'stepNotes',
      '存在步骤标题为空的情况，请补充完整', 'flagged'))
  }
  if (hasEmptyNote) {
    issues.push(createIssue('info', schemeIndex, schemeName, 'stepNotes',
      '存在步骤说明为空的情况，建议补充', 'flagged'))
  }

  return validated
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

function detectSchemaVersion(obj: Record<string, unknown>): SchemaVersion {
  if (typeof obj.schemeId === 'string') return 'v1'
  if (typeof obj.id === 'string') return 'legacy'
  return 'unknown'
}

function detectLegacyFields(obj: Record<string, unknown>): string[] {
  const found: string[] = []
  for (const legacyKey of Object.keys(LEGACY_FIELD_MAP)) {
    if (legacyKey in obj) {
      found.push(legacyKey)
    }
  }
  return found
}

function detectUnknownFields(obj: Record<string, unknown>): string[] {
  const found: string[] = []
  for (const key of Object.keys(obj)) {
    if (!KNOWN_FIELDS.has(key)) {
      found.push(key)
    }
  }
  return found
}

function validateSchemeInternal(
  obj: unknown,
  index: number,
  existingIds: Set<string>,
  importBatchIds: Set<string>
): { scheme: PatternScheme | null; issues: ImportIssue[]; rejected: boolean } {
  const issues: ImportIssue[] = []
  const o = (obj || {}) as Record<string, unknown>
  const displayName = (typeof o.name === 'string' && o.name) ? o.name : `方案${index + 1}`

  if (!obj || typeof obj !== 'object') {
    issues.push(createIssue('error', index, displayName, '_root',
      `第 ${index + 1} 项不是有效的对象，已拒绝导入`, 'rejected',
      typeof obj, undefined))
    return { scheme: null, issues, rejected: true }
  }

  const schemaVersion = detectSchemaVersion(o)
  if (schemaVersion === 'legacy') {
    issues.push(createIssue('info', index, displayName, '_schema',
      '检测到旧版数据格式（使用 id 而非 schemeId），已自动适配。建议导出为 v1 格式',
      'flagged', 'legacy(id)', 'v1(schemeId)'))
  } else if (schemaVersion === 'unknown') {
    issues.push(createIssue('error', index, displayName, '_schema',
      '无法识别数据格式，缺少 id/schemeId 字段', 'rejected',
      '无主键', undefined))
    return { scheme: null, issues, rejected: true }
  }

  const legacyFields = detectLegacyFields(o)
  legacyFields.forEach(lf => {
    issues.push(createIssue('info', index, displayName, lf,
      `检测到旧版字段「${lf}」，应改为「${LEGACY_FIELD_MAP[lf]}」，已自动映射`,
      'corrected', lf, LEGACY_FIELD_MAP[lf]))
  })

  const unknownFields = detectUnknownFields(o)
  unknownFields.forEach(uf => {
    issues.push(createIssue('warning', index, displayName, uf,
      `检测到未知字段「${uf}」，不在 API v1 规范中，导入后将保留但不处理`,
      'flagged', uf, undefined))
  })

  let schemeId = ''
  if (typeof o.schemeId === 'string' && o.schemeId.trim()) {
    schemeId = o.schemeId.trim()
  } else if (typeof o.id === 'string' && o.id.trim()) {
    schemeId = o.id.trim()
  }

  if (importBatchIds.has(schemeId)) {
    issues.push(createIssue('error', index, displayName, 'schemeId',
      `方案 ID「${schemeId}」在导入文件中重复，已拒绝重复项`, 'rejected',
      schemeId, undefined))
    return { scheme: null, issues, rejected: true }
  }

  if (existingIds.has(schemeId)) {
    issues.push(createIssue('warning', index, displayName, 'schemeId',
      `方案 ID「${schemeId}」与现有方案重复，将生成新 ID`, 'corrected',
      schemeId, '自动生成新ID'))
    schemeId = ''
  }

  if (!schemeId) {
    schemeId = generateId()
    issues.push(createIssue('warning', index, displayName, 'schemeId',
      '缺少有效主键，已自动生成新 ID', 'corrected',
      '空', schemeId))
  }
  importBatchIds.add(schemeId)

  const name = typeof o.name === 'string' ? o.name.trim() : ''
  if (!name) {
    issues.push(createIssue('error', index, displayName, 'name',
      '缺少方案名称，该字段为必填项，已拒绝导入', 'rejected',
      typeof o.name, undefined))
    return { scheme: null, issues, rejected: true }
  }

  let boxType: string = BOX_TYPES[0]
  if (isInArray(o.boxType, BOX_TYPES)) {
    boxType = o.boxType
  } else {
    issues.push(createIssue('warning', index, displayName, 'boxType',
      `盒型「${o.boxType}」无效，已修正为「${boxType}」`, 'corrected',
      String(o.boxType), boxType))
  }

  let mainColor: ColorInfo
  const mainColorResult = parseColorStrict(o.mainColor)
  if (mainColorResult.color) {
    mainColor = mainColorResult.color
  } else {
    const mc = o.mainColor as Record<string, unknown> | undefined
    if (mc && typeof mc.name === 'string') {
      const found = findColorByName(mc.name)
      if (found) {
        mainColor = found
        issues.push(createIssue('warning', index, displayName, 'mainColor',
          `主色 hex 值无效或为空，已按颜色名「${mc.name}」匹配为 ${found.hex}`, 'corrected',
          typeof mc.hex === 'string' ? mc.hex : 'undefined', found.hex))
      } else {
        mainColor = COLORS[0]
        issues.push(createIssue('warning', index, displayName, 'mainColor',
          `主色格式无效（颜色名「${mc.name}」不在色板中），已修正为默认色「${COLORS[0].name}」`, 'corrected',
          JSON.stringify(mc), `${COLORS[0].name}(${COLORS[0].hex})`))
      }
    } else if (mc && typeof mc.hex === 'string' && mc.hex.trim() === '') {
      mainColor = COLORS[0]
      issues.push(createIssue('error', index, displayName, 'mainColor',
        '主色 hex 值为空字符串，不符合 { name, hex } 规范，已修正为默认色', 'corrected',
        '""', `${COLORS[0].name}(${COLORS[0].hex})`))
    } else {
      mainColor = COLORS[0]
      issues.push(createIssue('warning', index, displayName, 'mainColor',
        `主色格式无效，已修正为默认色「${COLORS[0].name}」`, 'corrected',
        JSON.stringify(o.mainColor), `${COLORS[0].name}(${COLORS[0].hex})`))
    }
  }

  if (mainColor.hex.trim() === '') {
    issues.push(createIssue('error', index, displayName, 'mainColor',
      '主色 hex 为空字符串，颜色字段必须为 { name, hex } 且 hex 非空', 'flagged'))
  }

  let secondaryColor: ColorInfo
  const secColorResult = parseColorStrict(o.secondaryColor)
  if (secColorResult.color) {
    secondaryColor = secColorResult.color
  } else {
    const sc = o.secondaryColor as Record<string, unknown> | undefined
    if (sc && typeof sc.name === 'string') {
      const found = findColorByName(sc.name)
      if (found) {
        secondaryColor = found
        issues.push(createIssue('warning', index, displayName, 'secondaryColor',
          `辅色 hex 值无效或为空，已按颜色名「${sc.name}」匹配为 ${found.hex}`, 'corrected',
          typeof sc.hex === 'string' ? sc.hex : 'undefined', found.hex))
      } else {
        secondaryColor = COLORS[3]
        issues.push(createIssue('warning', index, displayName, 'secondaryColor',
          `辅色格式无效（颜色名「${sc.name}」不在色板中），已修正为默认色「${COLORS[3].name}」`, 'corrected',
          JSON.stringify(sc), `${COLORS[3].name}(${COLORS[3].hex})`))
      }
    } else if (sc && typeof sc.hex === 'string' && sc.hex.trim() === '') {
      secondaryColor = COLORS[3]
      issues.push(createIssue('error', index, displayName, 'secondaryColor',
        '辅色 hex 值为空字符串，不符合 { name, hex } 规范，已修正为默认色', 'corrected',
        '""', `${COLORS[3].name}(${COLORS[3].hex})`))
    } else {
      secondaryColor = COLORS[3]
      issues.push(createIssue('warning', index, displayName, 'secondaryColor',
        `辅色格式无效，已修正为默认色「${COLORS[3].name}」`, 'corrected',
        JSON.stringify(o.secondaryColor), `${COLORS[3].name}(${COLORS[3].hex})`))
    }
  }

  let lineMethod: LineMethod = '描金'
  if (isInArray(o.lineMethod, LINE_METHODS)) {
    lineMethod = o.lineMethod as LineMethod
  } else {
    issues.push(createIssue('warning', index, displayName, 'lineMethod',
      `描线方式「${o.lineMethod}」无效，已修正为「描金」`, 'corrected',
      String(o.lineMethod), '描金'))
  }

  let coatingCount: number | null = null
  if (o.coatingCount === null) {
    coatingCount = null
    issues.push(createIssue('warning', index, displayName, 'coatingCount',
      '罩面次数为 null，表示未填写，定稿前必须补充', 'flagged',
      'null', undefined))
  } else if (typeof o.coatingCount === 'number') {
    if (o.coatingCount === 0) {
      coatingCount = 0
      issues.push(createIssue('error', index, displayName, 'coatingCount',
        '罩面次数为 0，漆艺方案必须至少罩面 1 次，该方案无法定稿。请修正后重新导入', 'flagged',
        '0', undefined))
    } else if (o.coatingCount < 0) {
      coatingCount = null
      issues.push(createIssue('warning', index, displayName, 'coatingCount',
        `罩面次数为负数 ${o.coatingCount}，已重置为 null（未填写）`, 'corrected',
        String(o.coatingCount), 'null'))
    } else if (!Number.isInteger(o.coatingCount)) {
      coatingCount = Math.round(o.coatingCount)
      issues.push(createIssue('warning', index, displayName, 'coatingCount',
        `罩面次数为小数 ${o.coatingCount}，已取整为 ${coatingCount}`, 'corrected',
        String(o.coatingCount), String(coatingCount)))
    } else {
      coatingCount = o.coatingCount
    }
  } else if (o.coatingCount === undefined) {
    coatingCount = null
    issues.push(createIssue('warning', index, displayName, 'coatingCount',
      '缺少罩面次数字段 coatingCount，已设为 null（未填写）', 'corrected',
      'undefined', 'null'))
  } else {
    coatingCount = null
    issues.push(createIssue('warning', index, displayName, 'coatingCount',
      `罩面次数格式无效（${typeof o.coatingCount}），已设为 null`, 'corrected',
      String(o.coatingCount), 'null'))
  }

  let durationHours = 4
  if (typeof o.durationHours === 'number' && o.durationHours >= 0) {
    durationHours = o.durationHours
  } else {
    issues.push(createIssue('warning', index, displayName, 'durationHours',
      `时长无效（${o.durationHours}），已修正为 4 小时`, 'corrected',
      String(o.durationHours), '4'))
  }

  const targetAudience = typeof o.targetAudience === 'string' ? o.targetAudience : ''
  if (!targetAudience.trim()) {
    issues.push(createIssue('info', index, displayName, 'targetAudience',
      '适合人群为空，建议补充', 'flagged'))
  }

  const operationReminder = typeof o.operationReminder === 'string' ? o.operationReminder : ''
  if (!operationReminder.trim()) {
    issues.push(createIssue('info', index, displayName, 'operationReminder',
      '操作提醒为空，建议补充', 'flagged'))
  }

  let status: SchemeStatus = '待试配'
  if (isInArray(o.status, STATUSES)) {
    status = o.status as SchemeStatus
  } else {
    issues.push(createIssue('warning', index, displayName, 'status',
      `状态「${o.status}」无效，已修正为「待试配」`, 'corrected',
      String(o.status), '待试配'))
  }

  const colorDescription = typeof o.colorDescription === 'string' ? o.colorDescription : ''
  if (!colorDescription.trim()) {
    issues.push(createIssue('info', index, displayName, 'colorDescription',
      '配色说明为空，建议补充', 'flagged'))
  }

  const stepNotes = validateStepNotes(o.stepNotes, index, displayName, issues)

  let riskLevel: RiskLevel = '中'
  if (isInArray(o.riskLevel, RISK_LEVELS)) {
    riskLevel = o.riskLevel as RiskLevel
  } else {
    issues.push(createIssue('warning', index, displayName, 'riskLevel',
      `风险等级「${o.riskLevel}」无效，已修正为「中」`, 'corrected',
      String(o.riskLevel), '中'))
  }

  const now = Date.now()

  const reviewRecords = validateReviewRecordsStrict(o.reviewRecords, index, displayName, issues)
  const fieldChanges = validateFieldChangesStrict(o.fieldChanges, index, displayName, issues)
  const adjustmentReasons = validateAdjustmentReasonsStrict(o.adjustmentReasons, index, displayName, issues)
  const adjustmentProgress = validateAdjustmentProgressStrict(o.adjustmentProgress, index, displayName, issues)
  const finalizedSummary = validateFinalizedSummaryStrict(o.finalizedSummary, index, displayName, status, issues)

  if (status === '已定稿' && !finalizedSummary) {
    issues.push(createIssue('error', index, displayName, 'finalizedSummary',
      '状态为「已定稿」但缺少定稿摘要，定稿摘要可信度不足。已保留状态但标记为需补充摘要', 'flagged',
      'null', undefined))
  }

  if (status === '已定稿' && (coatingCount === null || coatingCount === 0)) {
    issues.push(createIssue('error', index, displayName, 'coatingCount',
      '状态为「已定稿」但罩面次数未填写或为0，已定稿方案必须有有效的罩面次数', 'flagged'))
  }

  if (status === '需调整' && adjustmentReasons.length === 0) {
    issues.push(createIssue('warning', index, displayName, 'adjustmentReasons',
      '状态为「需调整」但缺少调整原因，已标记为需补充', 'flagged'))
  }

  const createdAt = typeof o.createdAt === 'number' && o.createdAt > 0 ? o.createdAt : now
  const updatedAt = typeof o.updatedAt === 'number' && o.updatedAt > 0 ? o.updatedAt : now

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
    createdAt,
    updatedAt,
    reviewRecords,
    fieldChanges,
    adjustmentReasons,
    adjustmentProgress,
    finalizedSummary,
    importIssues: issues,
    schemaVersion
  }

  return { scheme, issues, rejected: false }
}

function validateReviewRecordsStrict(arr: unknown, schemeIndex: number, schemeName: string, issues: ImportIssue[]): ReviewRecord[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined && arr !== null) {
      issues.push(createIssue('warning', schemeIndex, schemeName, 'reviewRecords',
        '评审记录格式无效，不是数组，已重置为空', 'corrected',
        typeof arr, '[]'))
    }
    return []
  }
  const valid: ReviewRecord[] = []
  arr.forEach((item, i) => {
    if (isValidReviewRecord(item)) {
      valid.push(item)
    } else {
      issues.push(createIssue('info', schemeIndex, schemeName, 'reviewRecords',
        `第 ${i + 1} 条评审记录格式无效，已跳过`, 'discarded'))
    }
  })
  return valid
}

function validateFieldChangesStrict(arr: unknown, schemeIndex: number, schemeName: string, issues: ImportIssue[]): FieldChange[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined && arr !== null) {
      issues.push(createIssue('warning', schemeIndex, schemeName, 'fieldChanges',
        '变更记录格式无效，不是数组，已重置为空', 'corrected',
        typeof arr, '[]'))
    }
    return []
  }
  const valid: FieldChange[] = []
  arr.forEach((item, i) => {
    if (isValidFieldChange(item)) {
      valid.push(item)
    } else {
      issues.push(createIssue('info', schemeIndex, schemeName, 'fieldChanges',
        `第 ${i + 1} 条变更记录格式无效，已跳过`, 'discarded'))
    }
  })
  return valid
}

function validateAdjustmentReasonsStrict(arr: unknown, schemeIndex: number, schemeName: string, issues: ImportIssue[]): AdjustmentReason[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined && arr !== null) {
      issues.push(createIssue('warning', schemeIndex, schemeName, 'adjustmentReasons',
        '调整原因格式无效，不是数组，已重置为空', 'corrected',
        typeof arr, '[]'))
    }
    return []
  }
  const valid: AdjustmentReason[] = []
  arr.forEach((item, i) => {
    if (isValidAdjustmentReason(item)) {
      valid.push(item)
    } else {
      issues.push(createIssue('info', schemeIndex, schemeName, 'adjustmentReasons',
        `第 ${i + 1} 条调整原因格式无效，已跳过`, 'discarded'))
    }
  })
  return valid
}

function validateAdjustmentProgressStrict(arr: unknown, schemeIndex: number, schemeName: string, issues: ImportIssue[]): AdjustmentProgress[] {
  if (!Array.isArray(arr)) {
    if (arr !== undefined && arr !== null) {
      issues.push(createIssue('warning', schemeIndex, schemeName, 'adjustmentProgress',
        '调整进展格式无效，不是数组，已重置为空', 'corrected',
        typeof arr, '[]'))
    }
    return []
  }
  const valid: AdjustmentProgress[] = []
  arr.forEach((item, i) => {
    if (isValidAdjustmentProgress(item)) {
      valid.push(item)
    } else {
      issues.push(createIssue('info', schemeIndex, schemeName, 'adjustmentProgress',
        `第 ${i + 1} 条调整进展格式无效，已跳过`, 'discarded'))
    }
  })
  return valid
}

function validateFinalizedSummaryStrict(
  obj: unknown,
  schemeIndex: number,
  schemeName: string,
  status: SchemeStatus,
  issues: ImportIssue[]
): FinalizedSummary | null {
  if (obj === null || obj === undefined) return null
  if (isValidFinalizedSummary(obj)) return obj
  issues.push(createIssue('warning', schemeIndex, schemeName, 'finalizedSummary',
    '定稿摘要格式无效，已重置为空。若方案已定稿，请重新生成摘要', 'corrected',
    '无效格式', 'null'))
  return null
}

export function loadSchemes(): PatternScheme[] {
  try {
    const data = sessionStorage.getItem(STORAGE_KEY)
    if (data) {
      const parsed = JSON.parse(data)
      if (Array.isArray(parsed)) {
        return parsed.map((item, i) => {
          const { scheme } = validateSchemeInternal(item, i, new Set(), new Set())
          if (scheme) {
            scheme.importIssues = undefined
            return scheme
          }
          return createFallbackScheme(i)
        }).filter((s): s is PatternScheme => s !== null)
      }
    }
  } catch (e) {
    console.error('Failed to load schemes from storage:', e)
  }
  return []
}

function createFallbackScheme(index: number): PatternScheme {
  const now = Date.now()
  return {
    id: generateId(),
    name: `方案${index + 1}`,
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
    createdAt: now,
    updatedAt: now,
    reviewRecords: [],
    fieldChanges: [],
    adjustmentReasons: [],
    adjustmentProgress: [],
    finalizedSummary: null
  }
}

export function saveSchemes(schemes: PatternScheme[]): void {
  try {
    const cleaned = schemes.map(s => ({
      ...s,
      importIssues: undefined
    }))
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned))
  } catch (e) {
    console.error('Failed to save schemes to storage:', e)
  }
}

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8)
}

export function exportToJson(schemes: PatternScheme[]): void {
  const archives = schemes.map(s => ({
    schemeId: s.id,
    name: s.name,
    boxType: s.boxType,
    mainColor: s.mainColor,
    secondaryColor: s.secondaryColor,
    lineMethod: s.lineMethod,
    coatingCount: s.coatingCount,
    durationHours: s.durationHours,
    targetAudience: s.targetAudience,
    operationReminder: s.operationReminder,
    status: s.status,
    colorDescription: s.colorDescription,
    stepNotes: s.stepNotes,
    riskLevel: s.riskLevel,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    reviewRecords: s.reviewRecords,
    fieldChanges: s.fieldChanges,
    adjustmentReasons: s.adjustmentReasons,
    adjustmentProgress: s.adjustmentProgress,
    finalizedSummary: s.finalizedSummary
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

export function importFromJson(
  file: File,
  existingSchemes: PatternScheme[] = []
): Promise<ImportValidationResult> {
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

        const existingIds = new Set(existingSchemes.map(s => s.id))
        const importBatchIds = new Set<string>()
        const allIssues: ImportIssue[] = []
        const validatedSchemes: PatternScheme[] = []
        let rejectedCount = 0

        data.forEach((item, index) => {
          const { scheme, issues, rejected } = validateSchemeInternal(
            item, index, existingIds, importBatchIds
          )
          allIssues.push(...issues)
          if (rejected || !scheme) {
            rejectedCount++
          } else {
            validatedSchemes.push(scheme)
          }
        })

        const errorCount = allIssues.filter(i => i.severity === 'error').length
        const warningCount = allIssues.filter(i => i.severity === 'warning').length
        const infoCount = allIssues.filter(i => i.severity === 'info').length

        resolve({
          schemes: validatedSchemes,
          issues: allIssues,
          totalCount: data.length,
          successCount: validatedSchemes.length,
          rejectedCount,
          errorCount,
          warningCount,
          infoCount,
          schemaVersion: 'v1'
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

function validateExecutionOrder(
  obj: unknown,
  index: number,
  validSchemeIds: Set<string>
): { order: ExecutionOrder; issues: string[] } {
  const issues: string[] = []
  const o = (obj || {}) as Record<string, unknown>
  const now = Date.now()

  let orderId = typeof o.id === 'string' && o.id ? o.id
    : (typeof o.orderId === 'string' && o.orderId ? o.orderId : generateId())

  let schemeId = typeof o.schemeId === 'string' ? o.schemeId : ''
  if (!schemeId) {
    issues.push(`试制任务${index + 1}：缺少 schemeId，无法关联方案`)
  } else if (!validSchemeIds.has(schemeId)) {
    issues.push(`试制任务${index + 1}：schemeId「${schemeId}」不存在对应方案，任务可能无法正常显示`)
  }

  const schemeName = typeof o.schemeName === 'string' ? o.schemeName : `试制任务${index + 1}`
  const status: ExecutionStatus = isInArray(o.status, EXECUTION_STATUSES) ? o.status as ExecutionStatus : '待执行'
  const boxType = isInArray(o.boxType, BOX_TYPES) ? o.boxType as string : BOX_TYPES[0]
  const mainColor = parseColorStrict(o.mainColor).color || COLORS[0]
  const secondaryColor = parseColorStrict(o.secondaryColor).color || COLORS[3]
  const lineMethod = isInArray(o.lineMethod, LINE_METHODS) ? o.lineMethod as LineMethod : '描金'

  let coatingCount: number | null = null
  if (typeof o.coatingCount === 'number' && o.coatingCount >= 0) {
    coatingCount = o.coatingCount
  } else if (o.coatingCount === null) {
    coatingCount = null
  }

  const durationHours = typeof o.durationHours === 'number' && o.durationHours >= 0 ? o.durationHours : 4
  const targetAudience = typeof o.targetAudience === 'string' ? o.targetAudience : ''
  const operationReminder = typeof o.operationReminder === 'string' ? o.operationReminder : ''
  const colorDescription = typeof o.colorDescription === 'string' ? o.colorDescription : ''
  const riskLevel = isInArray(o.riskLevel, RISK_LEVELS) ? o.riskLevel as RiskLevel : '中'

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

  let missingInfo: string[] = []
  if (Array.isArray(o.missingInfo) && o.missingInfo.every(m => typeof m === 'string')) {
    missingInfo = o.missingInfo
  } else {
    issues.push(`试制任务「${schemeName}」：missingInfo 格式无效，已重置为空数组`)
  }

  const adjustmentReasons = validateAdjustmentReasonsStrict(o.adjustmentReasons, index, schemeName, [])
  const adjustmentProgress = validateAdjustmentProgressStrict(o.adjustmentProgress, index, schemeName, [])
  const currentExecutor = typeof o.currentExecutor === 'string' ? o.currentExecutor : null
  const totalActualHours = typeof o.totalActualHours === 'number' && o.totalActualHours >= 0 ? o.totalActualHours : 0
  const archived = typeof o.archived === 'boolean' ? o.archived : false
  const archivedAt = typeof o.archivedAt === 'number' && o.archivedAt > 0 ? o.archivedAt : null
  const round = typeof o.round === 'number' && o.round > 0 ? o.round : 1

  const order: ExecutionOrder = {
    id: orderId,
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
    totalActualHours,
    archived,
    archivedAt,
    round
  }

  return { order, issues }
}

export function loadExecutionOrders(validSchemeIds?: Set<string>): ExecutionOrder[] {
  try {
    const data = sessionStorage.getItem(EXECUTION_STORAGE_KEY)
    if (data) {
      const parsed = JSON.parse(data)
      if (Array.isArray(parsed)) {
        const schemeIds = validSchemeIds || new Set<string>()
        return parsed.map((item, i) => validateExecutionOrder(item, i, schemeIds).order)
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
