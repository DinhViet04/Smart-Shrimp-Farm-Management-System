/**
 * shrimp-health.service.ts
 *
 * API service for shrimp health records (FE-21).
 * Calls the NestJS backend via the shared apiFetch utility.
 */

import { apiFetch } from '../utils/api';

const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';

// ─── Types ────────────────────────────────────────────────────────────────────

export type ShrimpHealthStatusType =
  | 'NORMAL'
  | 'LETHARGIC'
  | 'EDGE_GATHERING'
  | 'LOSS_OF_APPETITE';

export type ShrimpSeverityType = 'NORMAL' | 'MILD' | 'MODERATE' | 'SEVERE';

export interface CreateShrimpHealthPayload {
  farmId: string;
  pondId: string;
  cropId: string;
  recordTime: string; // ISO 8601
  healthStatus: ShrimpHealthStatusType;
  severity: ShrimpSeverityType;
  affectedPercentage: number;
  note?: string;
}

export interface ShrimpHealthHistoryRecord {
  id: string;
  recordTime: string;
  farmName: string;
  pondName: string;
  cropId: string;
  cropStartDate: string;
  healthStatus: ShrimpHealthStatusType;
  severity: ShrimpSeverityType;
  affectedPercentage: number;
  note?: string;
  recordedBy: string;
  createdAt: string;
}

export interface ShrimpHealthDetail {
  id: string;
  farmId: string;
  farmName: string;
  pondId: string;
  pondName: string;
  cropId: string;
  cropStartDate: string;
  recordTime: string;
  healthStatus: ShrimpHealthStatusType;
  severity: ShrimpSeverityType;
  affectedPercentage: number;
  note?: string;
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Ca điều trị sức khỏe tôm (nhiều đợt) ─────────────────────────────────────

export type ShrimpTreatmentStatus = 'OPEN' | 'TREATING' | 'RECOVERED';
export type ShrimpTreatmentEventType = 'OPENED' | 'RECHECK' | 'TREATMENT' | 'RECOVERED' | 'REOPENED';

export interface ShrimpTreatmentMedicine {
  inventoryId: string;
  name: string;
  quantity: number;
  unit: string;
}

export interface ShrimpTreatmentStep {
  id: string;
  caseId: string;
  stepNo: number | null;
  eventType: ShrimpTreatmentEventType;
  treatment: string | null;
  observation: string | null;
  result: string | null;
  medicines: ShrimpTreatmentMedicine[] | null;
  healthStatus: ShrimpHealthStatusType | null;
  affectedPercentage: number | null;
  healthRecordId: string | null;
  createdAt: string;
  author?: { id: string; fullName: string; role?: string };
}

export interface ShrimpTreatmentCase {
  id: string;
  farmId: string;
  pondId: string;
  cropId: string;
  healthRecordId: string;
  status: ShrimpTreatmentStatus;
  startedAt: string | null;
  resolvedAt: string | null;
  resultNote: string | null;
  createdAt: string;
  updatedAt: string;
  openedBy?: { id: string; fullName: string; role?: string };
  healthRecord: {
    id: string;
    recordTime: string;
    healthStatus: ShrimpHealthStatusType;
    severity: ShrimpSeverityType;
    affectedPercentage: number;
    note: string | null;
    farm: { id: string; name: string };
    pond: { id: string; name: string; areaSize: number; depth: number };
    crop: { id: string; startDate: string; initialShrimpCount: number; stage?: string | null };
    recorder?: { id: string; fullName: string };
  };
  /** Chi tiết: toàn bộ nhật ký; danh sách: không có */
  steps?: ShrimpTreatmentStep[];
  /** Danh sách: số đợt điều trị & bước gần nhất */
  treatmentCount?: number;
  lastStep?: ShrimpTreatmentStep | null;
}

export interface TreatmentMedicinePayload {
  inventoryId: string;
  quantity: number;
}

async function readJson(response: Response, fallback: string) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      Array.isArray(data?.message) ? data.message.join(', ') : data?.message || fallback,
    );
  }
  return data;
}

// ─── Service ──────────────────────────────────────────────────────────────────

export const shrimpHealthService = {
  /**
   * POST /api/shrimp-health
   */
  create: async (
    payload: CreateShrimpHealthPayload,
  ): Promise<{ id: string; treatmentCaseId?: string | null; message: string }> => {
    const response = await apiFetch(`${apiUrl}/api/shrimp-health`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(
        Array.isArray(data?.message)
          ? data.message.join(', ')
          : data?.message || 'Không thể lưu bản ghi sức khỏe tôm',
      );
    }
    return data;
  },

  /**
   * GET /api/shrimp-health/history
   */
  getHistory: async (filters: {
    farmId?: string;
    pondId?: string;
    healthStatus?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    size?: number;
    sort?: 'asc' | 'desc';
  }): Promise<{
    content: ShrimpHealthHistoryRecord[];
    page: number;
    size: number;
    totalElements: number;
  }> => {
    const params = new URLSearchParams();
    if (filters.farmId) params.append('farmId', filters.farmId);
    if (filters.pondId) params.append('pondId', filters.pondId);
    if (filters.healthStatus) params.append('healthStatus', filters.healthStatus);
    if (filters.fromDate) params.append('fromDate', filters.fromDate);
    if (filters.toDate) params.append('toDate', filters.toDate);
    if (filters.page !== undefined) params.append('page', filters.page.toString());
    if (filters.size !== undefined) params.append('size', filters.size.toString());
    if (filters.sort) params.append('sort', filters.sort);

    const response = await apiFetch(
      `${apiUrl}/api/shrimp-health/history?${params.toString()}`,
    );
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.message || 'Không thể tải lịch sử sức khỏe tôm');
    }
    return data;
  },

  /**
   * GET /api/shrimp-health/:id
   */
  getById: async (id: string): Promise<ShrimpHealthDetail> => {
    const response = await apiFetch(`${apiUrl}/api/shrimp-health/${id}`);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.message || 'Không thể tải chi tiết bản ghi');
    }
    return data;
  },

  /** GET /api/shrimp-health/treatments — ACTIVE = cần điều trị, RECOVERED = lịch sử */
  getTreatments: async (filters: {
    status?: 'ACTIVE' | 'RECOVERED';
    farmId?: string;
    pondId?: string;
    page?: number;
    size?: number;
  } = {}): Promise<{ content: ShrimpTreatmentCase[]; page: number; size: number; totalElements: number }> => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== '') params.append(k, String(v));
    });
    const response = await apiFetch(`${apiUrl}/api/shrimp-health/treatments?${params.toString()}`);
    return readJson(response, 'Không thể tải danh sách ca điều trị');
  },

  getTreatment: async (id: string): Promise<ShrimpTreatmentCase> => {
    const response = await apiFetch(`${apiUrl}/api/shrimp-health/treatments/${id}`);
    return readJson(response, 'Không thể tải chi tiết ca điều trị');
  },

  /** Ghi 1 đợt điều trị — backend tự trừ kho thuốc/hóa chất trong cùng giao dịch */
  addTreatmentStep: async (
    id: string,
    payload: {
      treatment: string;
      observation?: string;
      result?: string;
      healthStatus?: ShrimpHealthStatusType;
      affectedPercentage?: number;
      medicines: TreatmentMedicinePayload[];
    },
  ): Promise<ShrimpTreatmentStep> => {
    const response = await apiFetch(`${apiUrl}/api/shrimp-health/treatments/${id}/steps`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return readJson(response, 'Không thể lưu đợt điều trị');
  },

  completeTreatment: async (
    id: string,
    payload: { resultNote: string; treatment?: string; medicines?: TreatmentMedicinePayload[] },
  ): Promise<ShrimpTreatmentCase> => {
    const response = await apiFetch(`${apiUrl}/api/shrimp-health/treatments/${id}/complete`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return readJson(response, 'Không thể hoàn tất ca điều trị');
  },

  reopenTreatment: async (id: string, reason: string): Promise<ShrimpTreatmentCase> => {
    const response = await apiFetch(`${apiUrl}/api/shrimp-health/treatments/${id}/reopen`, {
      method: 'PATCH',
      body: JSON.stringify({ reason }),
    });
    return readJson(response, 'Không thể mở lại ca điều trị');
  },
};
