/**
 * cropCycleGrouping.ts
 *
 * Tiện ích gom nhóm các ao và dữ liệu vụ nuôi theo chu kỳ vụ (Crop Cycle)
 * Đặc biệt hỗ trợ mô hình Công nghệ cao 2 giai đoạn:
 * Ao Ương (Giai đoạn 1) ──[Tách ao / Phân bổ]──▶ Các Ao Thương phẩm (Giai đoạn 2) ──▶ Thu hoạch
 */

import { type Crop } from '../services/crop.service';

export interface FarmInfo {
  id: string;
  name: string;
  farmingModel?: string | null;
}

export interface PondInfo {
  id: string;
  name: string;
  areaSize?: number;
  depth?: number;
  farmId: string;
}

export interface SplitAllocation {
  destinationPondId: string;
  destinationPondName: string;
  areaSize?: number;
  shrimpCount: number;
  ratioPercent: number;
  isCurrentPond: boolean;
  childCropId?: string;
  targetHarvestSize?: number | null;
}

export interface CommercialPondDetail {
  crop: Crop;
  pondId: string;
  pondName: string;
  areaSize: number;
  initialShrimpCount: number;
  startDate: string;
  harvestDate?: string | null;
  durationDays: number;
  harvestKg: number;
  harvestSize: number;
  harvestCount: number;
  revenue: number;
  cost: number;
  profit: number;
  fcr: number | null;
  survivalRate: number | null;
  status: 'ACTIVE' | 'HARVESTED' | 'FAILED';
  isOriginNurseryPond: boolean;
}

export interface NurseryStageInfo {
  cropId: string;
  pondId: string;
  pondName: string;
  areaSize: number;
  startDate: string;
  transferDate?: string | null;
  durationDays: number;
  initialShrimpCount: number;
  actualNurseryHarvest?: number | null;
  nurserySurvivalRate?: number | null;
  transferSize?: number | null;
  splitNote?: string | null;
  seedCost?: number | null;
  seedUnitPrice?: number | null;
  seedType?: string | null;
  isContinuedInSamePond: boolean;
}

export interface CropCycleTargets {
  targetHarvestSize: number | null;
  targetSurvivalRate: number | null;
  targetHarvestCount: number | null;
  targetBiomassKg: number | null;
  targetTotalFeedKg: number | null;
  targetFcr: number | null;
  expectedDurationDays: number | null;
  expectedHarvestDate: string | null;
}

export interface CropCycleTotals {
  totalPondsCount: number;
  totalStockedShrimp: number;
  totalHarvestKg: number;
  totalHarvestTons: string;
  totalHarvestCount: number;
  totalFeedKg: number;
  totalRevenue: number;
  commercialCost: number;
  nurseryCost: number;
  seedCost: number;
  electricityCost: number;
  otherCost: number;
  totalCost: number;
  totalProfit: number;
  avgFcr: number | null;
  avgHarvestSize: number | null;
  overallSurvivalRate: number | null;
  simpleAvgHarvestSize: number | null;
  simpleAvgSurvivalRate: number | null;
  simpleAvgFcr: number | null;
}

export interface CropCycle {
  id: string;
  code: string;
  name: string;
  farmId: string;
  farmName: string;
  farmingModel: string;
  isHighTech: boolean;
  isSplit: boolean;
  isClosed: boolean;
  allCommercialHarvested: boolean;
  status: 'COMPLETED' | 'READY_TO_CLOSE' | 'IN_PROGRESS' | 'FAILED';
  startDate: string;
  endDate: string | null;
  durationDays: number;

  nurseryInfo?: NurseryStageInfo;
  splitAllocations: SplitAllocation[];
  commercialPonds: CommercialPondDetail[];
  targets: CropCycleTargets;
  totals: CropCycleTotals;

  rootCrop: Crop;
  allCrops: Crop[];
}

/**
 * Suy đoán tên mùa vụ thân thiện từ ngày bắt đầu
 */
function getSeasonName(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return 'Vụ Nuôi';
    const month = d.getMonth() + 1; // 1-12
    const year = d.getFullYear();

    // Trước đây dùng "||" nên mọi tháng 1-11 đều thành "Thu Đông"
    if (month >= 9 && month <= 11) {
      return `Vụ Thu Đông ${year}`;
    } else if (month === 12 || month <= 2) {
      return `Vụ Đông Xuân ${year}`;
    } else if (month >= 3 && month <= 5) {
      return `Vụ Xuân Hè ${year}`;
    } else {
      return `Vụ Hè Thu ${year}`;
    }
  } catch {
    return 'Vụ Nuôi';
  }
}

/**
 * Tính số ngày giữa 2 mốc thời gian
 */
function diffInDays(start: string | Date, end: string | Date): number {
  try {
    const d1 = new Date(start);
    const d2 = new Date(end);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return 0;
    return Math.max(1, Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)));
  } catch {
    return 0;
  }
}

/**
 * Gom nhóm danh sách các vụ nuôi thành các Chu Kỳ Vụ Nuôi (Crop Cycles)
 */
export function groupCropsIntoCycles(
  allCrops: Crop[],
  farms: FarmInfo[] = [],
  ponds: PondInfo[] = []
): CropCycle[] {
  if (!allCrops || allCrops.length === 0) return [];

  const farmMap = new Map<string, FarmInfo>(farms.map((f) => [f.id, f]));
  const pondMap = new Map<string, PondInfo>(ponds.map((p) => [p.id, p]));
  const cropMap = new Map<string, Crop>(allCrops.map((c) => [c.id, c]));

  // 1. Phân loại cha - con
  // Tìm gốc (root) của từng crop
  function findRootCrop(crop: Crop): Crop {
    let curr = crop;
    const visited = new Set<string>();
    while (curr.parentCropId && cropMap.has(curr.parentCropId) && !visited.has(curr.parentCropId)) {
      visited.add(curr.id);
      curr = cropMap.get(curr.parentCropId)!;
    }
    return curr;
  }

  // Gom các crop vào từng root
  const rootGroups = new Map<string, Crop[]>();
  for (const crop of allCrops) {
    const root = findRootCrop(crop);
    if (!rootGroups.has(root.id)) {
      rootGroups.set(root.id, []);
    }
    rootGroups.get(root.id)!.push(crop);
  }

  // 2. Chuyển đổi từng nhóm root thành CropCycle
  const cycles: CropCycle[] = [];

  // Sắp xếp các nhóm theo ngày bắt đầu của ao gốc
  const sortedRootIds = Array.from(rootGroups.keys()).sort((a, b) => {
    const cropA = cropMap.get(a);
    const cropB = cropMap.get(b);
    const timeA = cropA ? new Date(cropA.startDate).getTime() : 0;
    const timeB = cropB ? new Date(cropB.startDate).getTime() : 0;
    return timeB - timeA; // Mới nhất lên trước
  });

  // Đếm thứ tự vụ theo trang trại để đặt tên "Vụ 1, Vụ 2, ..."
  const farmCycleCounter = new Map<string, number>();

  // Duyệt theo thứ tự cũ -> mới để gán số thứ tự Vụ 1, Vụ 2 chuẩn xác
  const chronologicalRootIds = [...sortedRootIds].reverse();
  const cycleIndexMap = new Map<string, number>();
  for (const rootId of chronologicalRootIds) {
    const rootCrop = cropMap.get(rootId)!;
    const farmId = rootCrop.pond?.farmId || 'unknown';
    const nextIdx = (farmCycleCounter.get(farmId) || 0) + 1;
    farmCycleCounter.set(farmId, nextIdx);
    cycleIndexMap.set(rootId, nextIdx);
  }

  for (const rootId of sortedRootIds) {
    const rootCrop = cropMap.get(rootId)!;
    const memberCrops = rootGroups.get(rootId)!;

    const farmId = rootCrop.pond?.farmId || '';
    const farm = farmMap.get(farmId) || rootCrop.pond?.farm;
    const farmName = farm?.name || rootCrop.pond?.farm?.name || 'Trang trại';
    const farmingModel = farm?.farmingModel || 'HIGH_TECH';

    // Xác định xem vụ này có tách ao hoặc là công nghệ cao không
    const hasNurseryStage =
      rootCrop.stage === 'NURSERY' ||
      !!rootCrop.actualNurseryHarvest ||
      !!rootCrop.transferDate ||
      memberCrops.some((c) => c.parentCropId === rootCrop.id);

    const isHighTech = farmingModel === 'HIGH_TECH' || hasNurseryStage;

    // Con giống thả ban đầu
    const totalStockedShrimp = rootCrop.initialShrimpCount || 0;

    // Thông tin Ao Ương
    let nurseryInfo: NurseryStageInfo | undefined = undefined;
    const splitAllocations: SplitAllocation[] = [];

    // Tìm các ao nhận tôm (child crops)
    const childCrops = memberCrops.filter((c) => c.parentCropId === rootCrop.id);
    const hasChildren = childCrops.length > 0;
    const isSplit = hasNurseryStage && (hasChildren || !!rootCrop.transferDate);

    // Kiểm tra xem ao ương có được giữ lại nuôi tiếp không
    // - Legacy seeded data: ao gốc chuyển thẳng thành COMMERCIAL và có childCrops
    // - New flow: tạo thêm 1 childCrop cùng pondId với ao ương gốc
    const rootIsAlsoCommercial =
      hasChildren &&
      (!!rootCrop.actualHarvestKg || rootCrop.status === 'ACTIVE') &&
      rootCrop.stage !== 'NURSERY';
    const isContinuedInSamePond =
      rootIsAlsoCommercial ||
      childCrops.some((c) => c.pondId === rootCrop.pondId);

    if (hasNurseryStage) {
      const nurseryPondObj = pondMap.get(rootCrop.pondId) || rootCrop.pond;
      const nurseryEndDate = rootCrop.transferDate || rootCrop.expectedTransferDate || new Date();
      const nurseryDoc = diffInDays(rootCrop.startDate, nurseryEndDate);

      nurseryInfo = {
        cropId: rootCrop.id,
        pondId: rootCrop.pondId,
        pondName: nurseryPondObj?.name || rootCrop.pond?.name || 'Ao Ương Dưỡng',
        areaSize: Number(nurseryPondObj?.areaSize || rootCrop.pond?.areaSize || 0),
        startDate: rootCrop.startDate,
        transferDate: rootCrop.transferDate || rootCrop.expectedTransferDate,
        durationDays: nurseryDoc,
        initialShrimpCount: totalStockedShrimp,
        actualNurseryHarvest: rootCrop.actualNurseryHarvest,
        nurserySurvivalRate: rootCrop.nurserySurvivalRate,
        transferSize: rootCrop.transferSize,
        splitNote: rootCrop.splitNote,
        seedCost: rootCrop.seedCost,
        seedUnitPrice: rootCrop.seedUnitPrice,
        seedType: rootCrop.seedType,
        isContinuedInSamePond,
      };

      // Xây dựng danh sách phân bổ tách ao
      const totalTransferred = rootCrop.actualNurseryHarvest || childCrops.reduce((s, c) => s + c.initialShrimpCount, 0);

      // Nếu giữ lại ao ương để nuôi tiếp (legacy data: ao gốc tự giữ phần dư)
      if (rootIsAlsoCommercial) {
        const allocatedToChildren = childCrops.reduce((s, c) => s + c.initialShrimpCount, 0);
        const keptShrimp = Math.max(0, totalTransferred - allocatedToChildren);
        if (keptShrimp > 0) {
          splitAllocations.push({
            destinationPondId: rootCrop.pondId,
            destinationPondName: nurseryPondObj?.name || 'Ao ương (Giữ nuôi tiếp)',
            areaSize: Number(nurseryPondObj?.areaSize || 0),
            shrimpCount: keptShrimp,
            ratioPercent: totalTransferred > 0 ? Number(((keptShrimp / totalTransferred) * 100).toFixed(1)) : 0,
            isCurrentPond: true,
            childCropId: rootCrop.id,
            targetHarvestSize: rootCrop.targetHarvestSize ?? null,
          });
        }
      }

      // Các ao con tách ra
      for (const child of childCrops) {
        const childPond = pondMap.get(child.pondId) || child.pond;
        splitAllocations.push({
          destinationPondId: child.pondId,
          destinationPondName: childPond?.name || child.pond?.name || 'Ao thương phẩm',
          areaSize: Number(childPond?.areaSize || child.pond?.areaSize || 0),
          shrimpCount: child.initialShrimpCount,
          ratioPercent: totalTransferred > 0 ? Number(((child.initialShrimpCount / totalTransferred) * 100).toFixed(1)) : 0,
          isCurrentPond: child.pondId === rootCrop.pondId,
          childCropId: child.id,
          targetHarvestSize: child.targetHarvestSize ?? null,
        });
      }
    }

    // Xây dựng danh sách các ao thương phẩm (Commercial Ponds)
    const commercialPonds: CommercialPondDetail[] = [];

    // Nếu ao gốc nuôi thương phẩm (legacy tiếp tục nuôi hoặc là vụ truyền thống 1 giai đoạn)
    const shouldIncludeRootInCommercial =
      (!hasChildren && rootCrop.stage !== 'NURSERY') ||
      rootIsAlsoCommercial ||
      (rootCrop.stage !== 'NURSERY' && rootCrop.actualHarvestKg && rootCrop.actualHarvestKg > 0);

    const calcPondOnlyCost = (c: Crop): number => {
      if (c.harvestFeedCost != null || c.harvestMedicineCost != null || c.harvestChemicalCost != null || c.harvestLaborCost != null) {
        // Nếu là legacy data đã gộp giống/điện/khác vào từng ao thì giữ nguyên actualHarvestCost nếu có harvestSeedCost
        if ((c.harvestSeedCost ?? 0) > 0 && c.actualHarvestCost != null) {
          return c.actualHarvestCost;
        }
        return (c.harvestFeedCost || 0) + (c.harvestMedicineCost || 0) + (c.harvestChemicalCost || 0) + (c.harvestLaborCost || 0);
      }
      return c.actualHarvestCost || 0;
    };

    if (shouldIncludeRootInCommercial) {
      const p = pondMap.get(rootCrop.pondId) || rootCrop.pond;
      const area = Number(p?.areaSize || rootCrop.pond?.areaSize || 0);
      const harvestDate = rootCrop.actualHarvestDate;
      const dur = harvestDate ? diffInDays(rootCrop.startDate, harvestDate) : (rootCrop.expectedDurationDays || 90);
      const pondCost = calcPondOnlyCost(rootCrop);
      const pondRev = rootCrop.actualHarvestRevenue || 0;

      commercialPonds.push({
        crop: rootCrop,
        pondId: rootCrop.pondId,
        pondName: p?.name || rootCrop.pond?.name || 'Ao nuôi chính',
        areaSize: area,
        initialShrimpCount: rootIsAlsoCommercial && splitAllocations[0] ? splitAllocations[0].shrimpCount : rootCrop.initialShrimpCount,
        startDate: rootCrop.startDate,
        harvestDate,
        durationDays: dur,
        harvestKg: rootCrop.actualHarvestKg || 0,
        harvestSize: rootCrop.actualHarvestSize || 0,
        harvestCount: rootCrop.actualHarvestCount || (rootCrop.actualHarvestKg && rootCrop.actualHarvestSize ? Math.round(rootCrop.actualHarvestKg * rootCrop.actualHarvestSize) : 0),
        revenue: pondRev,
        cost: pondCost,
        profit: pondRev > 0 || pondCost > 0 ? pondRev - pondCost : 0,
        fcr: rootCrop.actualHarvestFcr ?? null,
        survivalRate: rootCrop.actualHarvestSurvivalRate ?? null,
        status: rootCrop.status,
        isOriginNurseryPond: hasNurseryStage,
      });
    }

    // Thêm các ao con sau tách
    for (const child of childCrops) {
      const p = pondMap.get(child.pondId) || child.pond;
      const area = Number(p?.areaSize || child.pond?.areaSize || 0);
      const harvestDate = child.actualHarvestDate;
      const dur = harvestDate ? diffInDays(child.startDate, harvestDate) : (child.expectedDurationDays || 70);
      const pondCost = calcPondOnlyCost(child);
      const pondRev = child.actualHarvestRevenue || 0;

      commercialPonds.push({
        crop: child,
        pondId: child.pondId,
        pondName: p?.name || child.pond?.name || 'Ao thương phẩm',
        areaSize: area,
        initialShrimpCount: child.initialShrimpCount,
        startDate: child.startDate,
        harvestDate,
        durationDays: dur,
        harvestKg: child.actualHarvestKg || 0,
        harvestSize: child.actualHarvestSize || 0,
        harvestCount: child.actualHarvestCount || (child.actualHarvestKg && child.actualHarvestSize ? Math.round(child.actualHarvestKg * child.actualHarvestSize) : 0),
        revenue: pondRev,
        cost: pondCost,
        profit: pondRev > 0 || pondCost > 0 ? pondRev - pondCost : 0,
        fcr: child.actualHarvestFcr ?? null,
        survivalRate: child.actualHarvestSurvivalRate ?? null,
        status: child.status,
        isOriginNurseryPond: child.pondId === rootCrop.pondId,
      });
    }

    // Kiểm tra trạng thái đóng vụ
    const isLegacyMultiPond = rootIsAlsoCommercial || childCrops.some((c) => (c.harvestSeedCost ?? 0) > 0);
    const anyActive = memberCrops.some((c) => c.status === 'ACTIVE');
    const allFailed = memberCrops.every((c) => c.status === 'FAILED');
    const allCommercialHarvested =
      commercialPonds.length > 0 && commercialPonds.every((cp) => cp.status === 'HARVESTED');

    const isClosed = isLegacyMultiPond
      ? !anyActive && !allFailed
      : rootCrop.stage === 'NURSERY'
        ? Boolean(rootCrop.actualHarvestDate) && allCommercialHarvested
        : !anyActive &&
          !allFailed &&
          rootCrop.harvestElectricityCost !== null &&
          rootCrop.harvestElectricityCost !== undefined &&
          rootCrop.harvestOtherCost !== null &&
          rootCrop.harvestOtherCost !== undefined;

    // Tính toán tổng kết toàn vụ (Overall Totals)
    const totalHarvestKg = commercialPonds.reduce((s, cp) => s + cp.harvestKg, 0);
    const totalHarvestCount = commercialPonds.reduce((s, cp) => s + cp.harvestCount, 0);
    const totalRevenue = commercialPonds.reduce((s, cp) => s + cp.revenue, 0);
    const commercialCost = commercialPonds.reduce((s, cp) => s + cp.cost, 0);

    const nurseryCost =
      !isLegacyMultiPond && rootCrop.stage === 'NURSERY'
        ? (rootCrop.harvestFeedCost || 0) + (rootCrop.harvestMedicineCost || 0) + (rootCrop.harvestChemicalCost || 0)
        : 0;
    const seedCost = isLegacyMultiPond
      ? 0
      : (rootCrop.harvestSeedCost ?? rootCrop.seedCost ?? 0);
    const electricityCost = isLegacyMultiPond ? 0 : (rootCrop.harvestElectricityCost || 0);
    const otherCost = isLegacyMultiPond ? 0 : (rootCrop.harvestOtherCost || 0);

    const totalCost = isLegacyMultiPond
      ? commercialCost
      : isClosed
        ? commercialCost + nurseryCost + seedCost + electricityCost + otherCost
        : commercialCost;
    const totalProfit = isLegacyMultiPond
      ? commercialPonds.reduce((s, cp) => s + cp.profit, 0)
      : totalRevenue - totalCost;

    // Tính weighted FCR
    let weightedFcrSum = 0;
    let totalFcrKg = 0;
    for (const cp of commercialPonds) {
      if (cp.fcr && cp.harvestKg > 0) {
        weightedFcrSum += cp.fcr * cp.harvestKg;
        totalFcrKg += cp.harvestKg;
      }
    }
    const totalCycleFeedKg =
      (!isLegacyMultiPond && rootCrop.stage === 'NURSERY' ? (rootCrop.harvestFeedKg || 0) : 0) +
      commercialPonds.reduce((s, cp) => s + (cp.crop.harvestFeedKg || 0), 0);
    const avgFcr =
      !isLegacyMultiPond && allCommercialHarvested && totalHarvestKg > 0 && totalCycleFeedKg > 0
        ? Number((totalCycleFeedKg / totalHarvestKg).toFixed(2))
        : totalFcrKg > 0
          ? Number((weightedFcrSum / totalFcrKg).toFixed(2))
          : null;

    // Tính weighted Harvest Size
    const avgHarvestSize = totalHarvestKg > 0 && totalHarvestCount > 0
      ? Number((totalHarvestCount / totalHarvestKg).toFixed(1))
      : null;

    // Trung bình cộng đơn giản giữa các ao (tham khảo bổ sung)
    const harvestedSizeValues = commercialPonds.filter((cp) => cp.harvestSize > 0).map((cp) => cp.harvestSize);
    const simpleAvgHarvestSize =
      harvestedSizeValues.length > 0
        ? Number((harvestedSizeValues.reduce((a, b) => a + b, 0) / harvestedSizeValues.length).toFixed(1))
        : null;

    const harvestedSurvivalValues = commercialPonds
      .filter((cp) => cp.survivalRate !== null && cp.survivalRate > 0)
      .map((cp) => cp.survivalRate as number);
    const simpleAvgSurvivalRate =
      harvestedSurvivalValues.length > 0
        ? Number((harvestedSurvivalValues.reduce((a, b) => a + b, 0) / harvestedSurvivalValues.length).toFixed(1))
        : null;

    const harvestedFcrValues = commercialPonds
      .filter((cp) => cp.fcr !== null && cp.fcr > 0)
      .map((cp) => cp.fcr as number);
    const simpleAvgFcr =
      harvestedFcrValues.length > 0
        ? Number((harvestedFcrValues.reduce((a, b) => a + b, 0) / harvestedFcrValues.length).toFixed(2))
        : null;

    // Tỷ lệ sống tổng thể từ thả giống đến thu hoạch
    const overallSurvivalRate = totalStockedShrimp > 0 && totalHarvestCount > 0
      ? Number(((totalHarvestCount / totalStockedShrimp) * 100).toFixed(1))
      : null;

    // Chỉ tiêu kỹ thuật ban đầu của toàn vụ (lấy từ rootCrop khi khởi tạo vụ)
    const targetHarvestSize = rootCrop.targetHarvestSize ?? null;
    const targetSurvivalRate = rootCrop.targetSurvivalRate ?? null;
    const targetHarvestCount =
      totalStockedShrimp > 0 && targetSurvivalRate
        ? Math.round((totalStockedShrimp * targetSurvivalRate) / 100)
        : null;
    const targetBiomassKg =
      targetHarvestCount && targetHarvestSize && targetHarvestSize > 0
        ? Math.round(targetHarvestCount / targetHarvestSize)
        : null;
    const targetTotalFeedKg = rootCrop.targetTotalFeedKg ?? null;
    const targetFcr =
      targetTotalFeedKg && targetBiomassKg && targetBiomassKg > 0
        ? Number((targetTotalFeedKg / targetBiomassKg).toFixed(2))
        : null;
    const targets: CropCycleTargets = {
      targetHarvestSize,
      targetSurvivalRate,
      targetHarvestCount,
      targetBiomassKg,
      targetTotalFeedKg,
      targetFcr,
      expectedDurationDays: rootCrop.expectedDurationDays ?? null,
      expectedHarvestDate: rootCrop.expectedHarvestDate ?? null,
    };

    // Trạng thái vụ
    let status: CropCycle['status'];
    if (anyActive || (hasNurseryStage && !isSplit && !allFailed)) {
      status = 'IN_PROGRESS';
    } else if (allFailed) {
      status = 'FAILED';
    } else if (isClosed) {
      status = 'COMPLETED';
    } else if (allCommercialHarvested) {
      status = 'READY_TO_CLOSE';
    } else {
      status = 'IN_PROGRESS';
    }

    // Thời gian kết thúc vụ: ngày thu hoạch muộn nhất
    let latestEndDate: string | null = null;
    for (const c of memberCrops) {
      const d = c.actualHarvestDate || c.transferDate;
      if (d) {
        if (!latestEndDate || new Date(d).getTime() > new Date(latestEndDate).getTime()) {
          latestEndDate = d;
        }
      }
    }

    // Vụ đang nuôi: chưa có ngày kết thúc, số ngày = ngày tuổi tính tới hôm nay
    // (ngày tách ao của ao ương KHÔNG phải ngày kết thúc vụ)
    const isOngoing = status === 'IN_PROGRESS';
    const cycleEndDate = isOngoing ? null : latestEndDate;
    const durationDays = isOngoing
      ? Math.max(1, diffInDays(rootCrop.startDate, new Date().toISOString()))
      : latestEndDate
        ? diffInDays(rootCrop.startDate, latestEndDate)
        : (rootCrop.expectedDurationDays || 90);

    // Đặt tên vụ thông minh
    const cycleIndex = cycleIndexMap.get(rootId) || 1;
    const seasonName = getSeasonName(rootCrop.startDate);
    const cycleName = `Vụ ${cycleIndex}: ${seasonName}`;
    const startYear = new Date(rootCrop.startDate).getFullYear() || 2026;
    const cycleCode = `VU-${startYear}-${String(cycleIndex).padStart(2, '0')}`;

    // Đếm tổng số ao tham gia
    const uniquePondIds = new Set(memberCrops.map((c) => c.pondId));

    cycles.push({
      id: rootCrop.id,
      code: cycleCode,
      name: cycleName,
      farmId,
      farmName,
      farmingModel,
      isHighTech,
      isSplit,
      isClosed,
      allCommercialHarvested,
      status,
      startDate: rootCrop.startDate,
      endDate: cycleEndDate,
      durationDays,
      nurseryInfo,
      splitAllocations,
      commercialPonds,
      targets,
      totals: {
        totalPondsCount: uniquePondIds.size,
        totalStockedShrimp,
        totalHarvestKg,
        totalHarvestTons: (totalHarvestKg / 1000).toFixed(2),
        totalHarvestCount,
        totalFeedKg: Math.round(totalCycleFeedKg * 100) / 100,
        totalRevenue,
        commercialCost,
        nurseryCost,
        seedCost,
        electricityCost,
        otherCost,
        totalCost,
        totalProfit,
        avgFcr,
        avgHarvestSize,
        overallSurvivalRate,
        simpleAvgHarvestSize,
        simpleAvgSurvivalRate,
        simpleAvgFcr,
      },
      rootCrop,
      allCrops: memberCrops,
    });
  }

  // Vụ đang nuôi và chờ đóng vụ lên trước; cùng trạng thái giữ thứ tự mới nhất trước (sort ổn định)
  const priority = (s: CropCycle['status']) =>
    s === 'IN_PROGRESS' ? 2 : s === 'READY_TO_CLOSE' ? 1 : 0;
  return cycles.sort((a, b) => priority(b.status) - priority(a.status));
}
