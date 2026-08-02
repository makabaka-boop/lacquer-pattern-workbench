import type { PatternScheme, MaterialSummary, ExecutionOrder } from '../types'
import { checkSingleScheme, getSchemeReadiness } from './checker'

export function generateMaterialSummary(schemes: PatternScheme[], executionOrders: ExecutionOrder[] = []): {
  mainColors: MaterialSummary[]
  secondaryColors: MaterialSummary[]
  lineMethods: { method: string; count: number }[]
  totalSchemes: number
  totalHours: number
  totalEstimatedHours: number
  boxTypeSummary: { type: string; count: number }[]
  executableSchemes: PatternScheme[]
  allFinalizedSchemes: PatternScheme[]
  excludedSchemes: { name: string; reasons: string[] }[]
} {
  // 以每个方案的当前（最新）试制任务为准：
  // 只有「已定稿且当前任务已完成」才算完成试制验证；存在需返工/执行中的新任务时不得计入
  const latestOrderByScheme = new Map<string, ExecutionOrder>()
  executionOrders.forEach(o => {
    const prev = latestOrderByScheme.get(o.schemeId)
    if (!prev || o.createdAt >= prev.createdAt) {
      latestOrderByScheme.set(o.schemeId, o)
    }
  })

  const allFinalizedSchemes = schemes.filter(s =>
    s.status === '已定稿' && latestOrderByScheme.get(s.id)?.status === '已完成'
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
      const latestOrder = latestOrderByScheme.get(s.id)
      if (!latestOrder) {
        reasons.push('尚未生成试制任务')
      } else if (latestOrder.status !== '已完成') {
        reasons.push(`试制验证未完成（当前任务状态：${latestOrder.status}）`)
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
  let totalHours = 0
  let totalEstimatedHours = 0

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

    // 排期工时按试制记录修正：取预计时长与累计实际工时（含返工耗时）的较大者，避免偏乐观
    const actualHours = latestOrderByScheme.get(scheme.id)?.totalActualHours ?? 0
    totalEstimatedHours += scheme.durationHours
    totalHours += Math.max(scheme.durationHours, actualHours)
  })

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
    boxTypeSummary,
    executableSchemes: finalizedSchemes,
    allFinalizedSchemes,
    excludedSchemes
  }
}
