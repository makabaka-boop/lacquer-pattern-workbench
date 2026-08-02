import type { PatternScheme, MaterialSummary, ExecutionOrder } from '../types'
import { checkSingleScheme, getSchemeReadiness } from './checker'

export interface SchemeMaterialEntry {
  scheme: PatternScheme
  latestCompletedOrder: ExecutionOrder | null
  reworkCount: number
  actualHours: number
  estimatedHours: number
  effectiveHours: number
  eligible: boolean
  exclusionReasons: string[]
}

export interface MaterialSummaryResult {
  mainColors: MaterialSummary[]
  secondaryColors: MaterialSummary[]
  lineMethods: { method: string; count: number }[]
  totalSchemes: number
  totalHours: number
  totalEstimatedHours: number
  totalActualHours: number
  boxTypeSummary: { type: string; count: number }[]
  executableSchemes: PatternScheme[]
  entries: SchemeMaterialEntry[]
  allFinalizedSchemes: PatternScheme[]
  excludedSchemes: { name: string; reasons: string[] }[]
}

const ACTIVE_ORDER_STATUSES: ExecutionOrder['status'][] = ['待执行', '执行中', '需返工']

function isOrderActive(order: ExecutionOrder): boolean {
  return ACTIVE_ORDER_STATUSES.includes(order.status)
}

export function buildSchemeMaterialEntries(
  schemes: PatternScheme[],
  executionOrders: ExecutionOrder[] = []
): SchemeMaterialEntry[] {
  return schemes
    .filter(s => s.status === '已定稿')
    .map(scheme => {
      const orders = executionOrders.filter(
        e => e.schemeId === scheme.schemeId || e.schemeId === scheme.id
      )
      const completedOrders = orders
        .filter(e => e.status === '已完成')
        .sort((a, b) => (b.completedAt || b.updatedAt) - (a.completedAt || a.updatedAt))
      const latestCompletedOrder = completedOrders[0] || null
      const hasActiveOrder = orders.some(isOrderActive)
      const reworkCount = orders.filter(e => e.status === '需返工' || e.status === '已取消').length
      const reworkHistoryCount = orders.reduce(
        (acc, o) => acc + o.testRecords.filter(r => r.result === '需调整').length,
        0
      )

      const actualHours = latestCompletedOrder
        ? (latestCompletedOrder.totalActualHours || 0)
        : (completedOrders.reduce((sum, o) => Math.max(sum, o.totalActualHours || 0), 0))

      const estimatedHours = scheme.durationHours
      const effectiveHours = Math.max(actualHours, estimatedHours)

      const reasons: string[] = []
      if (orders.length === 0) {
        reasons.push('尚未生成试制任务')
      } else if (!latestCompletedOrder) {
        reasons.push('尚无已完成的试制任务')
      }
      if (hasActiveOrder) {
        const activeList = orders.filter(isOrderActive).map(o => o.status)
        reasons.push(`仍有未结束的试制任务（${Array.from(new Set(activeList)).join('、')}），不能备料`)
      }
      if (latestCompletedOrder && reworkHistoryCount > 0) {
        reasons.push(`历史共记录 ${reworkHistoryCount} 次「需调整」试配结果，建议复核定稿摘要`)
      }

      const readiness = getSchemeReadiness(scheme)
      if (readiness.blockingReasons.length > 0) reasons.push(...readiness.blockingReasons)
      if (readiness.hasMissingInfo) reasons.push('存在缺失的必填信息')
      if (readiness.hasDurationOverflow) reasons.push(`预计时长 ${scheme.durationHours}h 超出建议上限`)
      if (readiness.hasColorConflict) reasons.push('主辅色对比度较低，可能影响视觉层次')
      if (checkSingleScheme(scheme).some(c => c.type === 'error' && c.id.startsWith('summary-missing'))) {
        reasons.push('定稿摘要缺失或不可信')
      }

      const eligible = reasons.length === 0 && latestCompletedOrder !== null && !hasActiveOrder

      return {
        scheme,
        latestCompletedOrder,
        reworkCount: reworkHistoryCount,
        actualHours,
        estimatedHours,
        effectiveHours,
        eligible,
        exclusionReasons: reasons
      }
    })
}

export function generateMaterialSummary(
  schemes: PatternScheme[],
  executionOrders: ExecutionOrder[] = []
): MaterialSummaryResult {
  const entries = buildSchemeMaterialEntries(schemes, executionOrders)
  const executableEntries = entries.filter(e => e.eligible)
  const finalizedSchemes = executableEntries.map(e => e.scheme)

  const excludedSchemes = entries
    .filter(e => !e.eligible)
    .map(e => ({ name: e.scheme.name, reasons: e.exclusionReasons }))

  const allFinalizedSchemes = entries.map(e => e.scheme)

  const mainColorMap = new Map<string, { count: number; boxTypes: Set<string> }>()
  const secondaryColorMap = new Map<string, { count: number; boxTypes: Set<string> }>()
  const lineMethodMap = new Map<string, number>()
  const boxTypeMap = new Map<string, number>()
  let totalHours = 0
  let totalEstimatedHours = 0
  let totalActualHours = 0

  finalizedSchemes.forEach(scheme => {
    const entry = executableEntries.find(e => e.scheme.id === scheme.id)!

    const mc = scheme.mainColor.name
    if (!mainColorMap.has(mc)) mainColorMap.set(mc, { count: 0, boxTypes: new Set() })
    const mcData = mainColorMap.get(mc)!
    mcData.count++
    mcData.boxTypes.add(scheme.boxType)

    const sc = scheme.secondaryColor.name
    if (!secondaryColorMap.has(sc)) secondaryColorMap.set(sc, { count: 0, boxTypes: new Set() })
    const scData = secondaryColorMap.get(sc)!
    scData.count++
    scData.boxTypes.add(scheme.boxType)

    lineMethodMap.set(scheme.lineMethod, (lineMethodMap.get(scheme.lineMethod) || 0) + 1)
    boxTypeMap.set(scheme.boxType, (boxTypeMap.get(scheme.boxType) || 0) + 1)

    totalHours += entry.effectiveHours
    totalEstimatedHours += scheme.durationHours
    totalActualHours += entry.actualHours
  })

  const mainColors: MaterialSummary[] = Array.from(mainColorMap.entries())
    .map(([color, data]) => ({ color, count: data.count, boxTypes: Array.from(data.boxTypes) }))
    .sort((a, b) => b.count - a.count)

  const secondaryColors: MaterialSummary[] = Array.from(secondaryColorMap.entries())
    .map(([color, data]) => ({ color, count: data.count, boxTypes: Array.from(data.boxTypes) }))
    .sort((a, b) => b.count - a.count)

  const lineMethods = Array.from(lineMethodMap.entries())
    .map(([method, count]) => ({ method, count }))
    .sort((a, b) => b.count - a.count)

  const boxTypeSummary = Array.from(boxTypeMap.entries())
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count)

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
    entries,
    allFinalizedSchemes,
    excludedSchemes
  }
}
