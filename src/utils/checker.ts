import type { PatternScheme, CheckResult, SchemeReadiness, ImportIssue } from '../types'
import { MAX_SCHEMES_PER_BOX, MAX_ACTIVITY_DURATION } from '../constants'

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
      }
    : null
}

function colorBrightness(hex: string): number {
  const rgb = hexToRgb(hex)
  if (!rgb) return 0
  return (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000
}

function colorContrast(hex1: string, hex2: string): number {
  const b1 = colorBrightness(hex1)
  const b2 = colorBrightness(hex2)
  return Math.abs(b1 - b2)
}

function isColorConflict(mainHex: string, secondaryHex: string): boolean {
  const contrast = colorContrast(mainHex, secondaryHex)
  return contrast < 50
}

export function checkSingleScheme(scheme: PatternScheme): CheckResult[] {
  const results: CheckResult[] = []

  if (isColorConflict(scheme.mainColor.hex, scheme.secondaryColor.hex)) {
    results.push({
      id: `color-conflict-${scheme.id}`,
      type: 'warning',
      message: `主色「${scheme.mainColor.name}」与辅色「${scheme.secondaryColor.name}」对比度较低，可能影响视觉层次`
    })
  }

  if (!scheme.mainColor.hex || scheme.mainColor.hex.trim() === '') {
    results.push({
      id: `main-color-empty-${scheme.id}`,
      type: 'error',
      message: '主色 hex 值为空，颜色字段必须为 { name, hex } 且 hex 非空'
    })
  }

  if (!scheme.secondaryColor.hex || scheme.secondaryColor.hex.trim() === '') {
    results.push({
      id: `sec-color-empty-${scheme.id}`,
      type: 'error',
      message: '辅色 hex 值为空，颜色字段必须为 { name, hex } 且 hex 非空'
    })
  }

  if (scheme.coatingCount === null || scheme.coatingCount <= 0) {
    results.push({
      id: `coating-missing-${scheme.id}`,
      type: 'error',
      message: scheme.coatingCount === 0
        ? '罩面次数为 0，漆艺方案必须至少罩面 1 次'
        : '罩面次数未填写或无效'
    })
  }

  if (scheme.durationHours > MAX_ACTIVITY_DURATION) {
    results.push({
      id: `duration-overflow-${scheme.id}`,
      type: 'warning',
      message: `预计时长 ${scheme.durationHours} 小时超出活动窗口（建议 ≤ ${MAX_ACTIVITY_DURATION} 小时）`
    })
  }

  const stepNumbers = scheme.stepNotes.map(s => s.step)
  const expectedSteps = Array.from({ length: scheme.stepNotes.length }, (_, i) => i + 1)
  const hasStepOrderIssue = stepNumbers.some((n, i) => n !== expectedSteps[i])
  if (hasStepOrderIssue) {
    results.push({
      id: `step-order-${scheme.id}`,
      type: 'error',
      message: `工艺步骤序号乱序：当前 [${stepNumbers.join(', ')}]，应为 [${expectedSteps.join(', ')}]`
    })
  }

  const hasEmptyStepTitle = scheme.stepNotes.some(s => !s.title.trim())
  if (hasEmptyStepTitle) {
    results.push({
      id: `step-title-empty-${scheme.id}`,
      type: 'warning',
      message: '存在工艺步骤标题为空，请补充完整'
    })
  }

  if (scheme.status === '需调整') {
    if (scheme.adjustmentReasons.length === 0) {
      results.push({
        id: `adjustment-reason-missing-${scheme.id}`,
        type: 'error',
        message: '状态为「需调整」但未登记待处理原因，必须补充说明'
      })
    }
    if (scheme.adjustmentProgress.length === 0) {
      results.push({
        id: `adjustment-progress-missing-${scheme.id}`,
        type: 'warning',
        message: '状态为「需调整」但未记录处理进展，请及时更新'
      })
    }
  }

  if (scheme.status === '已定稿' && !scheme.finalizedSummary) {
    results.push({
      id: `summary-missing-${scheme.id}`,
      type: 'error',
      message: '已定稿方案未生成定稿摘要，定稿摘要可信度不足，请点击生成摘要'
    })
  }

  if (scheme.status === '已定稿' && (scheme.coatingCount === null || scheme.coatingCount <= 0)) {
    results.push({
      id: `finalized-invalid-${scheme.id}`,
      type: 'error',
      message: '已定稿方案必须填写有效的罩面次数（≥1）'
    })
  }

  if (scheme.importIssues && scheme.importIssues.length > 0) {
    const errorIssues = scheme.importIssues.filter(i => i.severity === 'error')
    const warningIssues = scheme.importIssues.filter(i => i.severity === 'warning')

    if (errorIssues.length > 0) {
      errorIssues.slice(0, 3).forEach((issue, idx) => {
        results.push({
          id: `import-error-${scheme.id}-${idx}`,
          type: 'error',
          message: `[导入问题] ${issue.message}`
        })
      })
      if (errorIssues.length > 3) {
        results.push({
          id: `import-error-more-${scheme.id}`,
          type: 'info',
          message: `另有 ${errorIssues.length - 3} 条导入错误，请查看导入报告`
        })
      }
    }

    if (warningIssues.length > 0) {
      results.push({
        id: `import-warning-summary-${scheme.id}`,
        type: 'warning',
        message: `存在 ${warningIssues.length} 条导入警告，部分字段已被自动修正`
      })
    }
  }

  return results
}

export function checkAllSchemes(schemes: PatternScheme[]): CheckResult[] {
  const allResults: CheckResult[] = []

  const boxTypeCount: Record<string, number> = {}
  schemes.forEach(s => {
    boxTypeCount[s.boxType] = (boxTypeCount[s.boxType] || 0) + 1
  })

  Object.entries(boxTypeCount).forEach(([boxType, count]) => {
    if (count > MAX_SCHEMES_PER_BOX) {
      allResults.push({
        id: `box-overflow-${boxType}`,
        type: 'warning',
        message: `「${boxType}」已有 ${count} 个方案，建议控制在 ${MAX_SCHEMES_PER_BOX} 个以内`
      })
    }
  })

  schemes.forEach(scheme => {
    allResults.push(...checkSingleScheme(scheme))
  })

  return allResults
}

export function getSchemeCheckCount(results: CheckResult[]): { errors: number; warnings: number; infos: number } {
  return {
    errors: results.filter(r => r.type === 'error').length,
    warnings: results.filter(r => r.type === 'warning').length,
    infos: results.filter(r => r.type === 'info').length
  }
}

export function getSchemeReadiness(scheme: PatternScheme): SchemeReadiness {
  const checks = checkSingleScheme(scheme)
  const errors = checks.filter(c => c.type === 'error')
  const warnings = checks.filter(c => c.type === 'warning')
  const infos = checks.filter(c => c.type === 'info')

  const blockingReasons = errors.map(e => e.message)

  const hasMissingInfo =
    scheme.coatingCount === null ||
    scheme.targetAudience.trim() === '' ||
    scheme.operationReminder.trim() === '' ||
    scheme.colorDescription.trim() === '' ||
    scheme.stepNotes.some(s => s.title.trim() === '' || s.note.trim() === '')

  const hasDurationOverflow = scheme.durationHours > MAX_ACTIVITY_DURATION

  const hasColorConflict = isColorConflict(scheme.mainColor.hex, scheme.secondaryColor.hex)

  const hasInsufficientAdjustment =
    scheme.status === '需调整' &&
    (scheme.adjustmentReasons.length === 0 || scheme.adjustmentProgress.length === 0)

  let priorityScore = 0
  if (errors.length > 0) priorityScore += errors.length * 100
  if (warnings.length > 0) priorityScore += warnings.length * 10
  if (infos.length > 0) priorityScore += infos.length * 1
  if (scheme.status === '需调整') {
    priorityScore += 50
    if (scheme.adjustmentProgress.length === 0) priorityScore += 30
  }
  if (scheme.status === '待试配') priorityScore += 20
  if (scheme.status === '已定稿' && !scheme.finalizedSummary) priorityScore += 15

  const isReadyForFinal =
    blockingReasons.length === 0 &&
    !hasMissingInfo &&
    !hasDurationOverflow &&
    !hasColorConflict &&
    scheme.status !== '需调整' &&
    scheme.status !== '仅展示'

  return {
    isReadyForFinal,
    blockingReasons,
    hasMissingInfo,
    hasDurationOverflow,
    hasColorConflict,
    hasInsufficientAdjustment,
    priorityScore
  }
}

export function isPriorityScheme(scheme: PatternScheme): boolean {
  const readiness = getSchemeReadiness(scheme)
  return (
    readiness.hasMissingInfo ||
    readiness.hasDurationOverflow ||
    readiness.hasColorConflict ||
    readiness.hasInsufficientAdjustment ||
    readiness.blockingReasons.length > 0
  )
}

export function sortSchemesByPriority(schemes: PatternScheme[]): PatternScheme[] {
  return [...schemes].sort((a, b) => {
    const ra = getSchemeReadiness(a)
    const rb = getSchemeReadiness(b)
    if (rb.priorityScore !== ra.priorityScore) {
      return rb.priorityScore - ra.priorityScore
    }
    return b.updatedAt - a.updatedAt
  })
}
