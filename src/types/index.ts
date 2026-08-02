export type SchemeStatus = '待试配' | '已定稿' | '需调整' | '仅展示'

export type RiskLevel = '低' | '中' | '高'

export type LineMethod = '描金' | '描银' | '黑漆描线' | '色漆描线' | '无描线'

export type WorkbenchView = 'all' | 'priority'

export type WorkbenchTab = 'list' | 'summary' | 'execution'

export type ReviewConclusion = '通过' | '需调整' | '待定' | '驳回'

export type ExecutionStatus = '待执行' | '执行中' | '已完成' | '需返工'

export type TestResult = '通过' | '需调整' | '待定'

export type ExecutionQuadrant = 'pending' | 'inProgress' | 'completed' | 'rework'

export type ChangeField =
  | 'name'
  | 'boxType'
  | 'mainColor'
  | 'secondaryColor'
  | 'lineMethod'
  | 'coatingCount'
  | 'durationHours'
  | 'targetAudience'
  | 'operationReminder'
  | 'status'
  | 'colorDescription'
  | 'riskLevel'
  | 'stepNotes'

export const CHANGE_FIELD_LABELS: Record<ChangeField, string> = {
  name: '方案名称',
  boxType: '盒型',
  mainColor: '主色',
  secondaryColor: '辅色',
  lineMethod: '描线方式',
  coatingCount: '罩面次数',
  durationHours: '预计时长',
  targetAudience: '适合人群',
  operationReminder: '操作提醒',
  status: '状态',
  colorDescription: '配色说明',
  riskLevel: '风险等级',
  stepNotes: '工艺步骤'
}

export interface ColorInfo {
  name: string
  hex: string
}

export interface StepNote {
  step: number
  title: string
  note: string
}

export interface ReviewRecord {
  id: string
  timestamp: number
  conclusion: ReviewConclusion
  reviewer: string
  comment: string
  statusBefore: SchemeStatus
  statusAfter: SchemeStatus
}

export interface FieldChange {
  id: string
  timestamp: number
  field: ChangeField
  fieldLabel: string
  beforeValue: string
  afterValue: string
  operator: string
  reason?: string
}

export interface AdjustmentReason {
  id: string
  createdAt: number
  content: string
}

export interface AdjustmentProgress {
  id: string
  timestamp: number
  content: string
  operator: string
}

export interface FinalizedSummary {
  generatedAt: number
  managerView: {
    decisionBasis: string
    riskAssessment: string
    keyHighlights: string[]
  }
  workbenchView: {
    executionStandard: string
    keyPoints: string[]
    qualityRequirements: string
  }
}

export interface PatternScheme {
  id: string
  name: string
  boxType: string
  mainColor: ColorInfo
  secondaryColor: ColorInfo
  lineMethod: LineMethod
  coatingCount: number | null
  durationHours: number
  targetAudience: string
  operationReminder: string
  status: SchemeStatus
  colorDescription: string
  stepNotes: StepNote[]
  riskLevel: RiskLevel
  createdAt: number
  updatedAt: number
  reviewRecords: ReviewRecord[]
  fieldChanges: FieldChange[]
  adjustmentReasons: AdjustmentReason[]
  adjustmentProgress: AdjustmentProgress[]
  finalizedSummary: FinalizedSummary | null
  importIssues?: ImportIssue[]
  schemaVersion?: SchemaVersion
}

export interface FilterOptions {
  boxType: string
  mainColor: string
  status: SchemeStatus | ''
  minDuration: number | null
  maxDuration: number | null
  riskLevel: RiskLevel | ''
}

export interface CheckResult {
  id: string
  type: 'error' | 'warning' | 'info'
  message: string
}

export interface MaterialSummary {
  color: string
  count: number
  boxTypes: string[]
}

export interface SchemeReadiness {
  isReadyForFinal: boolean
  blockingReasons: string[]
  hasMissingInfo: boolean
  hasDurationOverflow: boolean
  hasColorConflict: boolean
  hasInsufficientAdjustment: boolean
  priorityScore: number
}

export interface TestRecord {
  id: string
  timestamp: number
  result: TestResult
  executor: string
  actualHours: number | null
  issues: string
  suggestions: string
  statusBefore: ExecutionStatus
  statusAfter: ExecutionStatus
}

export interface ExecutionOrder {
  id: string
  schemeId: string
  schemeName: string
  status: ExecutionStatus
  boxType: string
  mainColor: ColorInfo
  secondaryColor: ColorInfo
  lineMethod: LineMethod
  coatingCount: number | null
  durationHours: number
  targetAudience: string
  operationReminder: string
  stepNotes: StepNote[]
  riskLevel: RiskLevel
  colorDescription: string
  createdAt: number
  updatedAt: number
  startedAt: number | null
  completedAt: number | null
  testRecords: TestRecord[]
  missingInfo: string[]
  adjustmentReasons: AdjustmentReason[]
  adjustmentProgress: AdjustmentProgress[]
  currentExecutor: string | null
  totalActualHours: number
  archived?: boolean
  archivedAt?: number | null
  round?: number
}

export interface ExecutionFilterOptions {
  boxType: string
  riskLevel: RiskLevel | ''
  status: ExecutionStatus | ''
  executor: string
  showArchived?: boolean
}

export type ImportIssueSeverity = 'error' | 'warning' | 'info'

export interface ImportIssue {
  id: string
  severity: ImportIssueSeverity
  schemeIndex: number
  schemeName: string
  field: string
  message: string
  originalValue?: string
  correctedValue?: string
  action: 'rejected' | 'corrected' | 'flagged' | 'discarded'
}

export interface ImportValidationResult {
  schemes: PatternScheme[]
  issues: ImportIssue[]
  totalCount: number
  successCount: number
  rejectedCount: number
  errorCount: number
  warningCount: number
  infoCount: number
  schemaVersion: string
}

export type SchemaVersion = 'v1' | 'legacy' | 'unknown'

export interface SchemeArchiveV1 {
  schemeId: string
  name: string
  boxType: string
  mainColor: ColorInfo
  secondaryColor: ColorInfo
  lineMethod: LineMethod
  coatingCount: number | null
  durationHours: number
  targetAudience: string
  operationReminder: string
  status: SchemeStatus
  colorDescription: string
  stepNotes: StepNote[]
  riskLevel: RiskLevel
  createdAt: number
  updatedAt: number
  reviewRecords: ReviewRecord[]
  fieldChanges: FieldChange[]
  adjustmentReasons: AdjustmentReason[]
  adjustmentProgress: AdjustmentProgress[]
  finalizedSummary: FinalizedSummary | null
}

export interface ExecutionOrderSnapshotV1 {
  orderId: string
  schemeId: string
  schemeName: string
  status: ExecutionStatus
  boxType: string
  mainColor: ColorInfo
  secondaryColor: ColorInfo
  lineMethod: LineMethod
  coatingCount: number | null
  durationHours: number
  targetAudience: string
  operationReminder: string
  stepNotes: StepNote[]
  riskLevel: RiskLevel
  colorDescription: string
  createdAt: number
  updatedAt: number
  startedAt: number | null
  completedAt: number | null
  testRecords: TestRecord[]
  missingInfo: string[]
  adjustmentReasons: AdjustmentReason[]
  adjustmentProgress: AdjustmentProgress[]
  currentExecutor: string | null
  totalActualHours: number
}
