import { apiFetch } from '../utils/api';
import { registerDataChangedHook } from './realtime';
import type { Crop } from './crop.service';

const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';

export interface OverviewFarm {
  id: string;
  name: string;
  location?: string | null;
  address: string;
  area: number;
  description?: string | null;
  status: string;
  ownerId: string;
  farmingModel?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OverviewPond {
  id: string;
  name: string;
  areaSize: number;
  depth: number;
  farmId: string;
  createdAt: string;
  updatedAt: string;
  farm?: OverviewFarm;
  latestSizeSample?: {
    abwGram?: number;
    sizePerKg?: number;
    adgGramPerDay?: number | null;
    estimatedBiomassKg?: number | null;
    estimatedTotalShrimp?: number | null;
    doc?: number | null;
    samplingDate?: string;
  } | null;
}

export interface PondOverview {
  farms: OverviewFarm[];
  ponds: OverviewPond[];
  crops: Crop[];
}

const OVERVIEW_CACHE_TTL_MS = 15_000;
let overviewCache: {
  token: string | null;
  workspaceId: string | null;
  expiresAt: number;
  data: PondOverview;
} | null = null;
let overviewRequest: {
  token: string | null;
  workspaceId: string | null;
  promise: Promise<PondOverview>;
} | null = null;

export function invalidatePondOverviewCache() {
  overviewCache = null;
  overviewRequest = null;
}

// Người khác sửa trang trại / ao / vụ nuôi -> bỏ cache để lần tải lại do realtime
// lấy dữ liệu mới thay vì trả về bản cache (tối đa 15s) đã cũ.
const OVERVIEW_RESOURCES = new Set(['farms', 'ponds', 'crops', 'shrimp-size', 'workspaces']);
registerDataChangedHook((event) => {
  const touched = event.resources?.length ? event.resources : [event.resource];
  if (touched.some((r) => OVERVIEW_RESOURCES.has(r))) invalidatePondOverviewCache();
});

async function getOverview(): Promise<PondOverview> {
  const token = localStorage.getItem('accessToken');
  const workspaceId = localStorage.getItem('active_workspace_id');
  if (
    overviewCache &&
    overviewCache.token === token &&
    overviewCache.workspaceId === workspaceId &&
    overviewCache.expiresAt > Date.now()
  ) {
    return overviewCache.data;
  }
  if (
    overviewRequest?.token === token &&
    overviewRequest?.workspaceId === workspaceId
  ) {
    return overviewRequest.promise;
  }

  const promise = (async () => {
    const response = await apiFetch(`${apiUrl}/api/ponds/overview`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.message || 'Không thể tải dữ liệu ao nuôi');
    }
    const overview = data as PondOverview;
    overviewCache = {
      token,
      workspaceId,
      expiresAt: Date.now() + OVERVIEW_CACHE_TTL_MS,
      data: overview,
    };
    return overview;
  })();

  overviewRequest = { token, workspaceId, promise };
  try {
    return await promise;
  } finally {
    if (overviewRequest?.promise === promise) overviewRequest = null;
  }
}

export const pondService = {
  getOverview,

  getAll: async () => {
    const response = await apiFetch(`${apiUrl}/api/ponds`);
    if (!response.ok) throw new Error('Failed to fetch ponds');
    return response.json();
  },

  getById: async (id: string) => {
    const response = await apiFetch(`${apiUrl}/api/ponds/${id}`);
    if (!response.ok) throw new Error('Failed to fetch pond');
    return response.json();
  },

  create: async (data: object) => {
    const response = await apiFetch(`${apiUrl}/api/ponds`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    const resData = await response.json();
    if (!response.ok) throw new Error(resData.message || 'Failed to create pond');
    invalidatePondOverviewCache();
    return resData;
  },

  createBulk: async (data: {
    farmId: string;
    ponds: Array<{ name: string; areaSize: number; depth: number }>;
  }) => {
    const response = await apiFetch(`${apiUrl}/api/ponds/bulk`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    const resData = await response.json();
    if (!response.ok) throw new Error(resData.message || 'Failed to create ponds');
    invalidatePondOverviewCache();
    return resData;
  },

  update: async (id: string, data: object) => {
    const response = await apiFetch(`${apiUrl}/api/ponds/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    const resData = await response.json();
    if (!response.ok) throw new Error(resData.message || 'Failed to update pond');
    invalidatePondOverviewCache();
    return resData;
  },

  remove: async (id: string) => {
    const response = await apiFetch(`${apiUrl}/api/ponds/${id}`, {
      method: 'DELETE',
    });
    const resData = await response.json();
    if (!response.ok) throw new Error(resData.message || 'Failed to delete pond');
    invalidatePondOverviewCache();
    return resData;
  },
};

