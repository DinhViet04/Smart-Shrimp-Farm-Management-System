import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import { incidentService, type Incident } from '../services/incident.service';
import { parseIncidentMetadata } from '../features/incidents/farmIncidentConstants';
import { createNotificationSocket } from '../services/realtime';
import { useRealtimeRefresh } from './useRealtimeRefresh';

type DashboardRole = 'ADMIN' | 'FARM_MANAGER' | 'TECHNICIAN' | 'FARMER';

export interface ActionBadgeCounts {
  /** Số ticket hỗ trợ đang OPEN chờ Admin tiếp nhận */
  openSupportTickets: number;
  /** Số sự cố cần người dùng hiện tại vào xử lý ngay */
  pendingIncidents: number;
  /** Số cảnh báo hệ thống mức DANGER/WARNING (dành cho Admin) */
  activeAlerts: number;
}

const VALID_FARM_CATEGORIES = [
  'thiết bị & máy móc',
  'thiết bị',
  'điện lưới & năng lượng',
  'điện & năng lượng',
  'điện & máy phát',
  'bờ ao, bạt lót & cống',
  'bờ ao & bạt hdpe',
  'bờ ao & hạ tầng',
  'kênh cấp & nguồn nước',
  'kho bãi & vật tư',
  'kho thức ăn & vật tư',
  'kho thức ăn & thuốc',
  'an ninh & sự cố khác',
  'an ninh & khẩn cấp',
  'sự cố khác / an ninh',
];

function isFarmInfrastructureIncident(incident: Incident): boolean {
  const { category } = parseIncidentMetadata(incident.title, incident.description);
  const catLower = (category || '').trim().toLowerCase();
  if (!catLower) return false;
  if (
    catLower.includes('sức khỏe') ||
    catLower.includes('dịch bệnh') ||
    catLower.includes('bệnh tôm') ||
    catLower.includes('môi trường') ||
    catLower.includes('nước ao')
  ) {
    return false;
  }
  return VALID_FARM_CATEGORIES.some(
    (validCat) => catLower.includes(validCat) || validCat.includes(catLower),
  );
}

/**
 * Đếm số mục đang cần người xử lý vào xem ngay theo vai trò để hiển thị badge
 * trên thanh điều hướng (giống badge Nhóm Chat), tự cập nhật realtime.
 */
export function useActionBadgeCounts(role: DashboardRole): ActionBadgeCounts {
  const [counts, setCounts] = useState<ActionBadgeCounts>({
    openSupportTickets: 0,
    pendingIncidents: 0,
    activeAlerts: 0,
  });

  const refreshIncidents = useCallback(async () => {
    try {
      if (role === 'ADMIN') {
        const res = await incidentService.getAll({ status: 'OPEN', size: 1 });
        setCounts((prev) => ({
          ...prev,
          pendingIncidents: res?.totalElements ?? 0,
        }));
        return;
      }

      if (role === 'FARM_MANAGER') {
        const res = await incidentService.getAll({ status: 'OPEN', size: 200 });
        const list = Array.isArray(res?.content) ? res.content : [];
        const unassignedFarm = list.filter(
          (i) => !i.assignedToId && isFarmInfrastructureIncident(i),
        ).length;
        setCounts((prev) => ({ ...prev, pendingIncidents: unassignedFarm }));
        return;
      }

      // TECHNICIAN / FARMER: sự cố trang trại được giao cho mình và chưa xử lý xong
      const res = await incidentService.getAll({
        assignedToMe: true,
        activeOnly: true,
        size: 100,
      });
      const list = Array.isArray(res?.content) ? res.content : [];
      const assignedActive = list.filter(
        (i) => i.status !== 'RESOLVED' && isFarmInfrastructureIncident(i),
      ).length;
      setCounts((prev) => ({ ...prev, pendingIncidents: assignedActive }));
    } catch {
      // Bỏ qua lỗi mạng tạm thời, giữ nguyên số hiện tại
    }
  }, [role]);

  const refreshSupportTickets = useCallback(async () => {
    if (role !== 'ADMIN') return;
    try {
      const response = await apiFetch(
        '/api/support-tickets?status=OPEN&pageSize=1',
      );
      if (!response.ok) return;
      const body = (await response.json()) as {
        pagination?: { total?: number };
      };
      setCounts((prev) => ({
        ...prev,
        openSupportTickets: body?.pagination?.total ?? 0,
      }));
    } catch {
      // ignore
    }
  }, [role]);

  const refreshAdminAlerts = useCallback(async () => {
    if (role !== 'ADMIN') return;
    try {
      const response = await apiFetch('/api/admin/alerts');
      if (!response.ok) return;
      const list = (await response.json()) as Array<{
        level?: string;
        count?: number;
      }>;
      const urgent = Array.isArray(list)
        ? list.filter(
            (a) =>
              (a.level === 'DANGER' || a.level === 'WARNING') &&
              (a.count ?? 0) > 0,
          ).length
        : 0;
      setCounts((prev) => ({ ...prev, activeAlerts: urgent }));
    } catch {
      // ignore
    }
  }, [role]);

  useEffect(() => {
    void refreshIncidents();
    if (role === 'ADMIN') {
      void refreshSupportTickets();
      void refreshAdminAlerts();
    }
  }, [role, refreshIncidents, refreshSupportTickets, refreshAdminAlerts]);

  useRealtimeRefresh(['incidents'], () => {
    void refreshIncidents();
    if (role === 'ADMIN') void refreshAdminAlerts();
  });

  useRealtimeRefresh(
    ['water-quality', 'environment', 'inventory', 'crops', 'ponds'],
    () => {
      void refreshAdminAlerts();
    },
    { enabled: role === 'ADMIN' },
  );

  useEffect(() => {
    if (role !== 'ADMIN') return;
    const token = localStorage.getItem('accessToken');
    if (!token) return;
    const socket = createNotificationSocket({
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
    });
    const onTicketChange = () => {
      void refreshSupportTickets();
    };
    socket.on('supportTicketCreated', onTicketChange);
    socket.on('supportTicketUpdated', onTicketChange);
    return () => {
      socket.off('supportTicketCreated', onTicketChange);
      socket.off('supportTicketUpdated', onTicketChange);
      socket.disconnect();
    };
  }, [role, refreshSupportTickets]);

  return counts;
}
