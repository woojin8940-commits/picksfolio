import { useCallback, useEffect, useRef, useState } from 'react';
import { opsApi, type OpsJob, type OpsTask } from '../../services/opsApi';

/**
 * 진행 중인 AI 작업과 승인 대기 카드를 함께 읽는다. 작업이 돌고 있으면 5초마다 다시 읽고,
 * 다 끝나면 멈춘다. refresh() 는 새 작업을 넣은 직후 부른다.
 */
export function useOpsQueue(username: string) {
  const [jobs, setJobs] = useState<OpsJob[]>([]);
  const [tasks, setTasks] = useState<OpsTask[]>([]);
  const [failed, setFailed] = useState<OpsJob[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const watched = useRef<Set<number>>(new Set());

  const refresh = useCallback(async () => {
    try {
      const [j, t] = await Promise.all([opsApi.activeJobs(username), opsApi.tasks(username)]);
      // 끝난 작업 중 실패한 것은 따로 읽어 이유를 보여 준다.
      const activeIds = new Set(j.jobs.map((x) => x.id));
      const finished = [...watched.current].filter((id) => !activeIds.has(id));
      if (finished.length) {
        const res = await Promise.all(finished.map((id) => opsApi.job(username, id).catch(() => null)));
        const bad = res.map((r) => r?.job).filter((x): x is OpsJob => !!x && x.status === 'failed');
        if (bad.length) setFailed((f) => [...bad, ...f].slice(0, 5));
        finished.forEach((id) => watched.current.delete(id));
      }
      j.jobs.forEach((x) => watched.current.add(x.id));
      setJobs(j.jobs);
      setTasks(t.tasks);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했어요.');
    } finally {
      setLoaded(true);
    }
  }, [username]);

  const watch = useCallback((ids: number[]) => {
    ids.forEach((id) => watched.current.add(id));
    void refresh();
  }, [refresh]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!jobs.length) return;
    const t = window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    return () => window.clearInterval(t);
  }, [jobs.length, refresh]);

  return { jobs, tasks, failed, loaded, error, refresh, watch, dismissFailed: () => setFailed([]) };
}
