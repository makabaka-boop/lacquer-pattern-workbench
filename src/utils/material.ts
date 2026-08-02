import type { PatternScheme, MaterialSummary, ExecutionOrder } from '../types'
import { checkSingleScheme, getSchemeReadiness } from './checker'

export function generateMaterialSummary(schemes: PatternScheme[], executionOrders: ExecutionOrder[] = []): {
  mainColors: MaterialSummary[]
  secondaryColors: MaterialSummary[]
  lineMethods: { method: string; count: number }[]
  totalSchemes: number
  totalHours: number
  totalEstimatedHours: number
  totalActualHours: number
  boxTypeSummary: { type: string; count: number }[]
  executableSchemes: PatternScheme[]
  allFinalizedSchemes: PatternScheme[]
  excludedSchemes: { name: string; reasons: string[] }[]
} {
  const activeOrders = executionOrders.filter(e => e.supersededAt === null)

  // 只有当前活动任务确已完成、且没有任何未完成/需返工的活动任务时，方案才算"完成试制验证"。
  // 多任务场景下，一个新的待执行/需返工任务会阻止方案进入备料。
  const schemeHasUnfinishedActive = new Set(
    activeOrders
      .filter(e => e.status === '待执行' || e.status === '执行中' || e.status === '需返工')
      .map(e => e.schemeId)
  )
  const completedExecutionSchemeIds = new Set(
    activeOrders
      .filter(e => e.status === '已完成' && !schemeHasUnfinishedActive.has(e.schemeId))
      .map(e => e.schemeId)
  )

  const allFinalizedSchemes = schemes.filter(s => 
    s.status === '已定稿' && completedExecutionSchemeIds.has(s.id)
  )

  const finalizedSchemes = allFinalizedSchemes.filter(s => {
    const readiness = getSchemeReadiness(s)
    return readiness.isReadyForFinal
  })

  const excludedSchemes = schemes
    .filter(s => s.status === '已定稿')
    .map(s => {
      const readiness = getSchemeReadiness(s)
      const reasons: string[] = []
      const hasCompletedExecution = completedExecutionSchemeIds.has(s.id)
      if (!hasCompletedExecution) {
        if (schemeHasUnfinishedActive.has(s.id)) reasons.push('存在未完成或需返工的试制任务')
        else reasons.push('试制任务尚未完成')
      }
      if (readiness.blockingReasons.length > 0) reasons.push(...readiness.blockingReasons)
      if (readiness.hasMissingInfo) reasons.push('存在缺失的必填信息')
      if (readiness.hasDurationOverflow) reasons.push(`预计时长 ${s.durationHours}h 超出建议上限`)
      if (readiness.hasColorConflict) reasons.push('主辅色对比度较低，可能影响视觉层次')
      return { scheme: s, reasons }
    })
    .filter(item => item.reasons.length > 0)
    .map(item => ({
      name: item.scheme.name,
      reasons: item.reasons
    }))

  const mainColorMap = new Map<string, { count: number; boxTypes: Set<string> }>()
  const secondaryColorMap = new Map<string, { count: number; boxTypes: Set<string> }>()
  const lineMethodMap = new Map<string, number>()
  const boxTypeMap = new Map<string, number>()
  let totalEstimatedHours = 0
  let totalActualHours = 0

  finalizedSchemes.forEach(scheme => {
    const mc = scheme.mainColor.name
    if (!mainColorMap.has(mc)) {
      mainColorMap.set(mc, { count: 0, boxTypes: new Set() })
    }
    const mcData = mainColorMap.get(mc)!
    mcData.count++
    mcData.boxTypes.add(scheme.boxType)

    const sc = scheme.secondaryColor.name
    if (!secondaryColorMap.has(sc)) {
      secondaryColorMap.set(sc, { count: 0, boxTypes: new Set() })
    }
    const scData = secondaryColorMap.get(sc)!
    scData.count++
    scData.boxTypes.add(scheme.boxType)

    const lm = scheme.lineMethod
    lineMethodMap.set(lm, (lineMethodMap.get(lm) || 0) + 1)

    boxTypeMap.set(scheme.boxType, (boxTypeMap.get(scheme.boxType) || 0) + 1)

    totalEstimatedHours += scheme.durationHours

    // 结合执行记录的真实耗时（含返工累计）：优先使用完成任务的 totalActualHours，
    // 缺失则回退到预计时长，使高风险/返工方案的排期不被低估。
    const schemeActive = activeOrders
      .filter(e => e.schemeId === scheme.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)
    const completed = schemeActive.find(e => e.status === '已完成')
    const actual = completed && completed.totalActualHours > 0
      ? completed.totalActualHours
      : scheme.durationHours
    totalActualHours += actual
  })

  // 备料排期口径以"实际/返工调整后工时"为准，同时保留纯预计工时供对比。
  const totalHours = totalActualHours

  const mainColors: MaterialSummary[] = Array.from(mainColorMap.entries()).map(([color, data]) => ({
    color,
    count: data.count,
    boxTypes: Array.from(data.boxTypes)
  })).sort((a, b) => b.count - a.count)

  const secondaryColors: MaterialSummary[] = Array.from(secondaryColorMap.entries()).map(([color, data]) => ({
    color,
    count: data.count,
    boxTypes: Array.from(data.boxTypes)
  })).sort((a, b) => b.count - a.count)

  const lineMethods = Array.from(lineMethodMap.entries()).map(([method, count]) => ({ method, count })).sort((a, b) => b.count - a.count)

  const boxTypeSummary = Array.from(boxTypeMap.entries()).map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count)

  return {
    mainColors,
    secondaryColors,
    lineMethods,
    totalSchemes: finalizedSchemes.length,
    totalHours,
    totalEstimatedHours,
    totalActualHours,
    boxTypeSummary,
    executableSchemes: finalizedSchemes,
    allFinalizedSchemes,
    excludedSchemes
  }
}
