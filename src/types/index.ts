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

export type ImportIssueSeverity = 'error' | 'warning' | 'info'

// 单条导入问题。error=违反《漆艺方案归档/API v1》契约、方案被拒收；
// warning=已按契约自动修正但需人工复核；info=保留原值但提示缺失字段。
export interface ImportIssue {
  // 源数组中的 0 基下标；-1 表示批次级别问题（如整体重复 id 统计）。
  index: number
  schemeName: string
  field: string
  severity: ImportIssueSeverity
  action: 'rejected' | 'corrected' | 'flagged'
  message: string
}

export interface ImportReport {
  schemes: PatternScheme[]
  issues: ImportIssue[]
  totalInput: number
  importedCount: number
  rejectedCount: number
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
  // 被"重新生成任务"取代的旧任务打上时间戳归档：保留审计但不再作为当前任务参与列表/筛选/统计，
  // 保证同一方案任意时刻只有一个当前任务（ExecutionOrderSnapshotV1 快照唯一）。
  supersededAt: number | null
  testRecords: TestRecord[]
  missingInfo: string[]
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
