import type { PatternScheme, MaterialSummary, ExecutionOrder } from '../types'
import { getSchemeReadiness } from './checker'

export interface SchemeExecutionInfo {
  schemeId: string
  latestCompletedOrder: ExecutionOrder | null
  activeOrders: ExecutionOrder[]
  totalRounds: number
  latestResult: '通过' | '需调整' | '待定' | null
  actualHours: number
  reworkCount: number
}

export interface MaterialExcludedScheme {
  name: string
  reasons: string[]
  category: 'not_finalized' | 'pending_execution' | 'has_rework' | 'readiness_failed' | 'no_completed'
}

export interface MaterialSummaryResult {
  mainColors: MaterialSummary[]
  secondaryColors: MaterialSummary[]
  lineMethods: { method: string; count: number }[]
  totalSchemes: number
  totalEstimatedHours: number
  totalActualHours: number
  boxTypeSummary: { type: string; count: number }[]
  readySchemes: PatternScheme[]
  excludedSchemes: MaterialExcludedScheme[]
  executionInfoMap: Map<string, SchemeExecutionInfo>
  finalizedTotal: number
}

function getSchemeExecutionInfo(
  schemeId: string,
  executionOrders: ExecutionOrder[]
): SchemeExecutionInfo {
  const nonArchivedOrders = executionOrders.filter(e => e.schemeId === schemeId && !e.archived)
  const completedOrders = nonArchivedOrders.filter(e => e.status === '已完成')
  const activeOrders = nonArchivedOrders.filter(e =>
    e.status === '待执行' || e.status === '执行中' || e.status === '需返工'
  )

  const latestCompletedOrder = completedOrders.length > 0
    ? completedOrders.sort((a, b) => (b.completedAt || b.updatedAt) - (a.completedAt || a.updatedAt))[0]
    : null

  let latestResult: '通过' | '需调整' | '待定' | null = null
  if (latestCompletedOrder && latestCompletedOrder.testRecords.length > 0) {
    const lastRecord = latestCompletedOrder.testRecords[latestCompletedOrder.testRecords.length - 1]
    latestResult = lastRecord.result
  }

  const reworkCount = nonArchivedOrders.filter(e => e.status === '需返工').length
  const actualHours = latestCompletedOrder?.totalActualHours || 0

  return {
    schemeId,
    latestCompletedOrder,
    activeOrders,
    totalRounds: nonArchivedOrders.length,
    latestResult,
    actualHours,
    reworkCount
  }
}

export function generateMaterialSummary(
  schemes: PatternScheme[],
  executionOrders: ExecutionOrder[] = []
): MaterialSummaryResult {
  const executionInfoMap = new Map<string, SchemeExecutionInfo>()
  schemes.forEach(s => {
    executionInfoMap.set(s.id, getSchemeExecutionInfo(s.id, executionOrders))
  })

  const readySchemes: PatternScheme[] = []
  const excludedSchemes: MaterialExcludedScheme[] = []

  let finalizedTotal = 0

  schemes.forEach(scheme => {
    if (scheme.status !== '已定稿') return
    finalizedTotal++

    const info = executionInfoMap.get(scheme.id)!
    const readiness = getSchemeReadiness(scheme)
    const reasons: string[] = []
    let category: MaterialExcludedScheme['category'] = 'readiness_failed'

    if (info.activeOrders.length > 0) {
      const activeStatuses = info.activeOrders.map(o => o.status).join('、')
      reasons.push(`存在未完成的试制任务（${activeStatuses}），需完成后才能备料`)
      category = 'pending_execution'
    }

    if (!info.latestCompletedOrder) {
      reasons.push('无已完成的试制验证记录')
      if (category === 'readiness_failed') category = 'no_completed'
    } else if (info.latestResult && info.latestResult !== '通过') {
      reasons.push(`最近试制结果为「${info.latestResult}」，未通过验证`)
      category = 'has_rework'
    }

    if (readiness.blockingReasons.length > 0) {
      reasons.push(...readiness.blockingReasons)
      if (category === 'readiness_failed' || (!info.latestCompletedOrder && category === 'no_completed')) {
        category = 'readiness_failed'
      }
    }
    if (readiness.hasMissingInfo) {
      reasons.push('存在缺失的必填信息')
    }
    if (readiness.hasDurationOverflow) {
      reasons.push(`预计时长 ${scheme.durationHours}h 超出建议上限`)
    }
    if (readiness.hasColorConflict) {
      reasons.push('主辅色对比度较低，可能影响视觉层次')
    }
    if (scheme.status === '已定稿' && !scheme.finalizedSummary) {
      reasons.push('已定稿但缺少定稿摘要')
    }

    if (reasons.length === 0) {
      readySchemes.push(scheme)
    } else {
      excludedSchemes.push({
        name: scheme.name,
        reasons,
        category
      })
    }
  })

  const mainColorMap = new Map<string, { count: number; boxTypes: Set<string> }>()
  const secondaryColorMap = new Map<string, { count: number; boxTypes: Set<string> }>()
  const lineMethodMap = new Map<string, number>()
  const boxTypeMap = new Map<string, number>()
  let totalEstimatedHours = 0
  let totalActualHours = 0

  readySchemes.forEach(scheme => {
    const info = executionInfoMap.get(scheme.id)!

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
    totalActualHours += info.actualHours || scheme.durationHours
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
    totalSchemes: readySchemes.length,
    totalEstimatedHours,
    totalActualHours,
    boxTypeSummary,
    readySchemes,
    excludedSchemes,
    executionInfoMap,
    finalizedTotal
  }
}
