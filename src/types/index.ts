export const ARCHIVE_VERSION_V1 = 'SchemeArchiveV1' as const
export const EXECUTION_SNAPSHOT_VERSION_V1 = 'ExecutionOrderSnapshotV1' as const

export type ArchiveVersion = typeof ARCHIVE_VERSION_V1
export type ExecutionSnapshotVersion = typeof EXECUTION_SNAPSHOT_VERSION_V1

export type ImportIssueSeverity = 'error' | 'warning' | 'info'

export type ImportIssueCode =
  | 'NOT_OBJECT'
  | 'MISSING_SCHEME_ID'
  | 'DUPLICATE_SCHEME_ID'
  | 'DUPLICATE_DISPLAY_ID'
  | 'MISSING_NAME'
  | 'EMPTY_NAME'
  | 'INVALID_BOX_TYPE'
  | 'INVALID_COLOR'
  | 'EMPTY_COLOR_HEX'
  | 'EMPTY_COLOR_NAME'
  | 'INVALID_LINE_METHOD'
  | 'INVALID_COATING_COUNT'
  | 'COATING_COUNT_ZERO'
  | 'INVALID_DURATION'
  | 'INVALID_STATUS'
  | 'INVALID_RISK_LEVEL'
  | 'MISSING_STEP_NOTES'
  | 'EMPTY_STEP_NOTES'
  | 'INVALID_STEP_NOTE'
  | 'STEP_NUMBER_OUT_OF_ORDER'
  | 'STEP_NUMBER_DUPLICATE'
  | 'STEP_NUMBER_NOT_START_ONE'
  | 'MISSING_TARGET_AUDIENCE'
  | 'MISSING_OPERATION_REMINDER'
  | 'MISSING_COLOR_DESCRIPTION'
  | 'FINALIZED_WITHOUT_SUMMARY'
  | 'INVALID_SUMMARY'
  | 'INVALID_REVIEW_RECORD'
  | 'INVALID_FIELD_CHANGE'
  | 'INVALID_ADJUSTMENT_REASON'
  | 'INVALID_ADJUSTMENT_PROGRESS'
  | 'STATUS_ADJUST_WITHOUT_REASON'
  | 'INVALID_ARCHIVE_VERSION'
  | 'LEGACY_VERSION_UPGRADED'
  | 'ID_SCHEME_ID_MISMATCH'
  | 'INVALID_EXECUTION_SNAPSHOT'
  | 'MISSING_SCHEME_SNAPSHOT'
  | 'SCHEME_NOT_VALIDATED'

export interface ImportIssue {
  row: number
  schemeName: string
  schemeId?: string
  severity: ImportIssueSeverity
  code: ImportIssueCode
  field?: string
  message: string
  originalValue?: unknown
  fixedValue?: unknown
  autoFixed: boolean
}

export interface ImportResult {
  schemes: PatternScheme[]
  issues: ImportIssue[]
  errorCount: number
  warningCount: number
  infoCount: number
  rejectedCount: number
  acceptedCount: number
}

export type SchemeStatus = '待试配' | '已定稿' | '需调整' | '仅展示'

export type RiskLevel = '低' | '中' | '高'

export type LineMethod = '描金' | '描银' | '黑漆描线' | '色漆描线' | '无描线'

export type WorkbenchView = 'all' | 'priority'

export type WorkbenchTab = 'list' | 'summary' | 'execution'

export type ReviewConclusion = '通过' | '需调整' | '待定' | '驳回'

export type ExecutionStatus = '待执行' | '执行中' | '已完成' | '需返工' | '已取消'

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
  | 'finalizedSummary'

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
  stepNotes: '工艺步骤',
  finalizedSummary: '定稿摘要'
}

export type StepChangeAction = 'add' | 'update' | 'delete' | 'move' | 'reorder'

export interface StepChangeDetail {
  action: StepChangeAction
  stepNumber?: number
  beforeTitle?: string
  afterTitle?: string
  beforeNote?: string
  afterNote?: string
  fromIndex?: number
  toIndex?: number
  summary: string
}

export interface FinalizedSummaryChangeDetail {
  forced: boolean
  blockingReasons: string[]
  warnings: string[]
  operator: string
  batchId?: string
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
  stepChange?: StepChangeDetail
  finalizedChange?: FinalizedSummaryChangeDetail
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
  schemeId: string
  archiveVersion: ArchiveVersion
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
  importWarnings?: ImportIssue[]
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
  snapshotVersion: ExecutionSnapshotVersion
  schemeId: string
  schemeSnapshot: PatternScheme | null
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
  missingInfoSnapshotAt: number
  adjustmentReasons: AdjustmentReason[]
  adjustmentProgress: AdjustmentProgress[]
  currentExecutor: string | null
  totalActualHours: number
}

export interface ExecutionFilterOptions {
  boxType: string
  riskLevel: RiskLevel | ''
  status: ExecutionStatus | ''
  executor: string
}
