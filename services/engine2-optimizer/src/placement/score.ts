export type FactorName =
  | 'distance'
  | 'consolidation'
  | 'utilization'
  | 'affinity'
  | 'velocity'
  | 'zone'
  | 'capacity'
  | 'weight_level'
  | 'compat';

export interface FactorBreakdown {
  factor: FactorName;
  weight: number;
  value: number;
  contribution: number;
  applied: boolean;
  neutral?: boolean;
  note?: string;
}

export interface ScoreCandidateArgs {
  distFromDock: number;
  maxDist: number;
  currentSku: string | null;
  productSku: string;
  canFitFull: boolean;
  shelfHoldsSku: boolean;
  currentQty: number;
  suggestedQty: number;
  capacity: number;
  sameCategoryNeighbours: number;
  occupiedNeighbours: number;
  skuPickedUnits: number | null;
  totalPickHistorySkus: number;
  skusWithStrictlyFewerPicks: number;
  // Phase 9 Explainable parameters
  explainable?: boolean;
  weight_g?: number;
  level?: number;
  zone_role?: string;
  temp_zone?: string;
  productTempZone?: string;
  compat_group?: string;
  fragile?: boolean;
  abc_class?: string;
  distFromPack?: number;
}

export interface ScoreResult {
  score: number;
  velocity_applied: boolean;
  velocity_note: string;
  weights: Record<string, number>;
  breakdown: FactorBreakdown[];
}

export function scoreCandidate(args: ScoreCandidateArgs): ScoreResult {
  const {
    distFromDock,
    maxDist,
    currentSku,
    productSku,
    canFitFull,
    shelfHoldsSku,
    currentQty,
    suggestedQty,
    capacity,
    sameCategoryNeighbours,
    occupiedNeighbours,
    skuPickedUnits,
    totalPickHistorySkus,
    skusWithStrictlyFewerPicks,
    explainable,
    weight_g,
    level,
    zone_role,
    abc_class
  } = args;

  // 1. Distance value
  const distanceValue =
    maxDist > 0 && Number.isFinite(distFromDock)
      ? Math.max(0, Math.min(1, 1 - distFromDock / maxDist))
      : (maxDist === 0 ? 1 : 0);

  // If Phase 9 explainable scoring requested
  if (explainable) {
    // 1. Velocity (weight 0.30)
    let velocityApplied = false;
    let velocityValue = 0.5;
    let velocityNote = 'Estimated from product ABC velocity class.';

    if (skuPickedUnits !== null && skuPickedUnits >= 1 && totalPickHistorySkus >= 3) {
      velocityApplied = true;
      const vp = skusWithStrictlyFewerPicks / (totalPickHistorySkus - 1);
      velocityValue = 1 - Math.abs(vp - distanceValue);
      velocityNote = 'Calculated from 30-day pick movement history.';
    } else {
      const cls = (abc_class || 'B').toUpperCase();
      if (cls === 'A') velocityValue = 1.0;
      else if (cls === 'B') velocityValue = 0.7;
      else velocityValue = 0.4;
      velocityApplied = true;
    }

    // 2. Zone Role (weight 0.20)
    let zoneValue = 0.6;
    let zoneNote = 'Standard storage zone';
    const role = (zone_role || 'PICK_FACE').toUpperCase();
    if (role === 'PICK_FACE') {
      zoneValue = 1.0;
      zoneNote = 'Active pick-face bin (highest pick accessibility)';
    } else if (role === 'RESERVE') {
      zoneValue = 0.6;
      zoneNote = 'Reserve bulk storage bin';
    } else {
      zoneValue = 0.4;
      zoneNote = 'Buffer zone bin';
    }
    if (currentSku && currentSku.toUpperCase() === productSku.toUpperCase()) {
      zoneValue = Math.min(1.0, zoneValue + 0.2);
      zoneNote += ' + SKU consolidation match';
    }

    // 3. Capacity (weight 0.15)
    const utilizationValue = Math.min(1, (currentQty + suggestedQty) / capacity);
    const capacityValue = canFitFull ? Math.max(utilizationValue, 0.8) : utilizationValue * 0.7;
    const capacityNote = canFitFull
      ? `Full ${suggestedQty} units fit (utilization ${Math.round(utilizationValue * 100)}%)`
      : `Partial fit (${suggestedQty}/${capacity} units)`;

    // 4. Distance (weight 0.15)
    const distNote = `${distFromDock.toFixed(1)}m from receiving dock`;

    // 5. Weight Level (weight 0.10)
    const itemWeight = weight_g ?? 250;
    const shelfLevel = level ?? 1;
    let weightLevelValue = 0.8;
    let weightLevelNote = `Weight ${itemWeight}g on shelf level ${shelfLevel}`;

    if (itemWeight >= 1000) {
      // Heavy items prefer lower levels (1 or 2)
      if (shelfLevel === 1) weightLevelValue = 1.0;
      else if (shelfLevel === 2) weightLevelValue = 0.8;
      else if (shelfLevel === 3) weightLevelValue = 0.4;
      else weightLevelValue = 0.2;
      weightLevelNote = `Heavy product (${itemWeight}g) on Level ${shelfLevel} (ergonomic lower shelf)`;
    } else if (itemWeight >= 500) {
      if (shelfLevel <= 2) weightLevelValue = 1.0;
      else if (shelfLevel === 3) weightLevelValue = 0.8;
      else weightLevelValue = 0.5;
      weightLevelNote = `Medium product (${itemWeight}g) on Level ${shelfLevel}`;
    } else {
      // Light items
      if (shelfLevel >= 2 && shelfLevel <= 4) weightLevelValue = 1.0;
      else if (shelfLevel === 1) weightLevelValue = 0.9;
      else weightLevelValue = 0.7;
      weightLevelNote = `Lightweight product (${itemWeight}g) on Level ${shelfLevel}`;
    }

    // 6. Compatibility (weight 0.10)
    let compatValue = 0.7;
    let compatNeutral = false;
    let compatNote: string | undefined;

    if (occupiedNeighbours === 0) {
      compatValue = 0.7;
      compatNeutral = true;
      compatNote = 'Empty neighbourhood — neutral compatibility';
    } else {
      compatValue = sameCategoryNeighbours / occupiedNeighbours;
      compatNote = `${sameCategoryNeighbours}/${occupiedNeighbours} neighbouring bins share category`;
    }

    const wVel = 0.30;
    const wZone = 0.20;
    const wCap = 0.15;
    const wDist = 0.15;
    const wWeight = 0.10;
    const wCompat = 0.10;

    const rawScore =
      wVel * velocityValue +
      wZone * zoneValue +
      wCap * capacityValue +
      wDist * distanceValue +
      wWeight * weightLevelValue +
      wCompat * compatValue;

    const finalScore = Math.round(100 * rawScore * 100) / 100;

    const breakdown: FactorBreakdown[] = [
      {
        factor: 'velocity',
        weight: wVel,
        value: Math.round(velocityValue * 1000) / 1000,
        contribution: Math.round(wVel * velocityValue * 100 * 100) / 100,
        applied: true,
        note: velocityNote
      },
      {
        factor: 'zone',
        weight: wZone,
        value: Math.round(zoneValue * 1000) / 1000,
        contribution: Math.round(wZone * zoneValue * 100 * 100) / 100,
        applied: true,
        note: zoneNote
      },
      {
        factor: 'capacity',
        weight: wCap,
        value: Math.round(capacityValue * 1000) / 1000,
        contribution: Math.round(wCap * capacityValue * 100 * 100) / 100,
        applied: true,
        note: capacityNote
      },
      {
        factor: 'distance',
        weight: wDist,
        value: Math.round(distanceValue * 1000) / 1000,
        contribution: Math.round(wDist * distanceValue * 100 * 100) / 100,
        applied: true,
        note: distNote
      },
      {
        factor: 'weight_level',
        weight: wWeight,
        value: Math.round(weightLevelValue * 1000) / 1000,
        contribution: Math.round(wWeight * weightLevelValue * 100 * 100) / 100,
        applied: true,
        note: weightLevelNote
      },
      {
        factor: 'compat',
        weight: wCompat,
        value: Math.round(compatValue * 1000) / 1000,
        contribution: Math.round(wCompat * compatValue * 100 * 100) / 100,
        applied: true,
        neutral: compatNeutral,
        note: compatNote
      }
    ];

    return {
      score: finalScore,
      velocity_applied: velocityApplied,
      velocity_note: velocityNote,
      weights: {
        velocity: wVel,
        zone: wZone,
        capacity: wCap,
        distance: wDist,
        weight_level: wWeight,
        compat: wCompat
      },
      breakdown
    };
  }

  // Legacy fallback for golden unit tests (P4-T02)
  let consolidationValue = 0.4;
  if (currentSku && currentSku.toUpperCase() === productSku.toUpperCase()) {
    consolidationValue = canFitFull ? 1.0 : 0.7;
  } else if (shelfHoldsSku) {
    consolidationValue = 0.6;
  } else {
    consolidationValue = 0.4;
  }

  const utilizationValue = Math.min(1, (currentQty + suggestedQty) / capacity);

  let affinityValue = 0.5;
  let affinityNeutral = false;
  let affinityNote: string | undefined;

  if (occupiedNeighbours === 0) {
    affinityValue = 0.5;
    affinityNeutral = true;
    affinityNote = 'No neighbouring stock — neutral value, not a measurement';
  } else {
    affinityValue = sameCategoryNeighbours / occupiedNeighbours;
  }

  let velocityApplied = false;
  let velocityValue = 0;
  let velocityNote = 'Not enough pick history; velocity ignored.';

  if (
    skuPickedUnits !== null &&
    skuPickedUnits >= 1 &&
    totalPickHistorySkus >= 3
  ) {
    velocityApplied = true;
    const vp = skusWithStrictlyFewerPicks / (totalPickHistorySkus - 1);
    velocityValue = 1 - Math.abs(vp - distanceValue);
    velocityNote = 'Velocity factor applied based on 30-day pick movement history.';
  }

  let wDist = 0.25;
  let wCons = 0.30;
  let wUtil = 0.15;
  let wAffin = 0.15;
  let wVel = 0.15;

  if (!velocityApplied) {
    wDist = 0.25 / 0.85;
    wCons = 0.30 / 0.85;
    wUtil = 0.15 / 0.85;
    wAffin = 0.15 / 0.85;
    wVel = 0;
  }

  const rawScore =
    wDist * distanceValue +
    wCons * consolidationValue +
    wUtil * utilizationValue +
    wAffin * affinityValue +
    (velocityApplied ? wVel * velocityValue : 0);

  const finalScore = Math.round(100 * rawScore * 100) / 100;

  const breakdown: FactorBreakdown[] = [
    {
      factor: 'distance',
      weight: Math.round(wDist * 1000) / 1000,
      value: Math.round(distanceValue * 1000) / 1000,
      contribution: Math.round(wDist * distanceValue * 100 * 100) / 100,
      applied: true
    },
    {
      factor: 'consolidation',
      weight: Math.round(wCons * 1000) / 1000,
      value: Math.round(consolidationValue * 1000) / 1000,
      contribution: Math.round(wCons * consolidationValue * 100 * 100) / 100,
      applied: true
    },
    {
      factor: 'utilization',
      weight: Math.round(wUtil * 1000) / 1000,
      value: Math.round(utilizationValue * 1000) / 1000,
      contribution: Math.round(wUtil * utilizationValue * 100 * 100) / 100,
      applied: true
    },
    {
      factor: 'affinity',
      weight: Math.round(wAffin * 1000) / 1000,
      value: Math.round(affinityValue * 1000) / 1000,
      contribution: Math.round(wAffin * affinityValue * 100 * 100) / 100,
      applied: true,
      neutral: affinityNeutral,
      note: affinityNote
    },
    {
      factor: 'velocity',
      weight: Math.round(wVel * 1000) / 1000,
      value: Math.round(velocityValue * 1000) / 1000,
      contribution: Math.round(wVel * velocityValue * 100 * 100) / 100,
      applied: velocityApplied,
      note: velocityNote
    }
  ];

  return {
    score: finalScore,
    velocity_applied: velocityApplied,
    velocity_note: velocityNote,
    weights: {
      distance: Math.round(wDist * 1000) / 1000,
      consolidation: Math.round(wCons * 1000) / 1000,
      utilization: Math.round(wUtil * 1000) / 1000,
      affinity: Math.round(wAffin * 1000) / 1000,
      velocity: Math.round(wVel * 1000) / 1000
    },
    breakdown
  };
}
