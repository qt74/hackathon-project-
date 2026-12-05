'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ReactFlow, {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  type Edge,
  type Node,
  type NodeProps,
} from 'reactflow';
import 'reactflow/dist/style.css';

import { useI18n } from '@/lib/i18n';
import type { OrgPayload } from '@/lib/types';
import type { LiveEvent } from '@/lib/useLiveEvents';

import { Badge, Dot, cx } from '../ui';
import { Icon } from '../ui/Icon';

/**
 * The interactive organisation map.
 *
 * The brain sits in the middle, the seven departments ring it, and clicking a
 * department expands its agents. An edge animates only while that part of the
 * organisation is actually doing something: the pulse comes from real
 * server-sent events, not from a timer.
 */

const STATUS_COLOUR: Record<string, string> = {
  idle: 'var(--line-strong)',
  working: 'var(--series-1)',
  reviewing: 'var(--series-7)',
  waiting_approval: 'var(--status-warning)',
  completed: 'var(--status-good)',
  failed: 'var(--status-critical)',
  paused: 'var(--status-serious)',
  disabled: 'var(--line-strong)',
};

interface BrainData {
  label: string;
  agents: number;
  working: number;
}

function BrainNode({ data }: NodeProps<BrainData>) {
  const { t, formatNumber } = useI18n();
  return (
    <div className="w-56 rounded-2xl border-2 border-[var(--series-1)] bg-surface p-4 text-center shadow-card">
      <Handle type="source" position={Position.Bottom} />
      <Handle type="target" position={Position.Top} />
      <span
        className="mx-auto grid h-10 w-10 place-items-center rounded-xl text-white"
        style={{ background: 'var(--series-1)' }}
      >
        <Icon name="brain" size={20} />
      </span>
      <p className="mt-2 text-sm font-semibold text-ink">{data.label}</p>
      <p className="mt-0.5 text-xs text-ink-2">
        {formatNumber(data.agents)} {t('common.agents')} · {formatNumber(data.working)}{' '}
        {t('common.working')}
      </p>
    </div>
  );
}

interface DeptData {
  label: string;
  mandate: string;
  headcount: number;
  working: number;
  colour: string;
  expanded: boolean;
  onToggle: () => void;
}

function DeptNode({ data }: NodeProps<DeptData>) {
  const { t, formatNumber } = useI18n();
  return (
    <button
      onClick={data.onToggle}
      className={cx(
        'w-52 rounded-2xl border bg-surface p-3 text-start shadow-card transition hover:border-line-strong',
        data.expanded ? 'border-[var(--series-1)]' : 'border-line',
      )}
    >
      <Handle type="target" position={Position.Top} />
      <Handle type="source" position={Position.Bottom} />
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-sm font-semibold text-ink">{data.label}</p>
        <Dot color={data.working ? 'var(--series-1)' : 'var(--line-strong)'} pulse={data.working > 0} />
      </div>
      <p className="mt-1 line-clamp-2 text-xs text-ink-2">{data.mandate}</p>
      <p className="mt-1.5 text-xs text-ink-3">
        {formatNumber(data.headcount)} {t('common.agents')}
        {data.working ? ` · ${formatNumber(data.working)} ${t('common.working')}` : ''}
      </p>
    </button>
  );
}

interface AgentData {
  label: string;
  role: string;
  status: string;
  enabled: boolean;
  cost: number;
  onOpen: () => void;
}

function AgentNode({ data }: NodeProps<AgentData>) {
  return (
    <button
      onClick={data.onOpen}
      className="w-44 rounded-xl border border-line bg-surface p-2.5 text-start shadow-card transition hover:border-line-strong"
    >
      <Handle type="target" position={Position.Top} />
      <div className="flex items-center gap-1.5">
        <Dot
          color={STATUS_COLOUR[data.status] ?? 'var(--line-strong)'}
          pulse={data.status === 'working' || data.status === 'reviewing'}
        />
        <p className="truncate text-xs font-medium text-ink">{data.label}</p>
      </div>
      <p className="mt-0.5 truncate text-[11px] text-ink-3">{data.role}</p>
      {!data.enabled ? (
        <span className="mt-1 inline-block text-[10px] font-medium uppercase text-[var(--status-serious)]">
          disabled
        </span>
      ) : null}
    </button>
  );
}

const NODE_TYPES = { brain: BrainNode, dept: DeptNode, agent: AgentNode };

export function OrgMap({
  org,
  events,
  onOpenAgent,
}: {
  org: OrgPayload;
  events: LiveEvent[];
  onOpenAgent: (slug: string) => void;
}) {
  const { locale } = useI18n();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [hot, setHot] = useState<Record<string, number>>({});

  // An edge glows for a few seconds after a real event touches that department.
  useEffect(() => {
    const latest = events[0];
    if (!latest?.department_key) return;
    const key = latest.department_key;
    setHot((h) => ({ ...h, [key]: Date.now() }));
    const id = window.setTimeout(() => {
      setHot((h) => {
        const next = { ...h };
        delete next[key];
        return next;
      });
    }, 4000);
    return () => window.clearTimeout(id);
  }, [events]);

  const toggle = useCallback((key: string) => {
    setExpanded((cur) => (cur === key ? null : key));
  }, []);

  const { nodes, edges } = useMemo(() => {
    const ns: Node[] = [];
    const es: Edge[] = [];
    const depts = [...org.departments].sort((a, b) => a.sort_order - b.sort_order);
    // Departments wrap onto rows of four. One long row of seven forces the
    // auto-fit down to ~0.35 zoom, where a node's label is unreadable; wrapping
    // halves the width and keeps the map legible without panning.
    const spacing = 250;
    const perRow = 4;
    const rowGap = 140;
    const rows = Math.ceil(depts.length / perRow);
    const width = Math.max(0, (Math.min(depts.length, perRow) - 1) * spacing);
    const deptY = (i: number) => 220 + Math.floor(i / perRow) * rowGap;
    const deptX = (i: number) => {
      const row = Math.floor(i / perRow);
      const inRow = depts.slice(row * perRow, row * perRow + perRow).length;
      const rowWidth = (inRow - 1) * spacing;
      return (width - rowWidth) / 2 + (i % perRow) * spacing;
    };
    const agentTop = 220 + rows * rowGap + 80;

    ns.push({
      id: 'brain',
      type: 'brain',
      position: { x: width / 2 - 24, y: 0 },
      data: {
        label: locale === 'ar' ? org.brain.label_ar : org.brain.label,
        agents: org.totals.agents,
        working: org.totals.working,
      },
      draggable: false,
    });

    depts.forEach((d, i) => {
      const x = deptX(i);
      ns.push({
        id: `dept-${d.key}`,
        type: 'dept',
        position: { x, y: deptY(i) },
        data: {
          label: locale === 'ar' ? d.name_ar : d.name,
          mandate: locale === 'ar' ? d.mandate_ar : d.mandate,
          headcount: d.headcount,
          working: d.working,
          colour: d.colour,
          expanded: expanded === d.key,
          onToggle: () => toggle(d.key),
        },
        draggable: false,
      });

      const live = Boolean(hot[d.key]) || d.working > 0;
      es.push({
        id: `e-brain-${d.key}`,
        source: 'brain',
        target: `dept-${d.key}`,
        animated: live,
        style: {
          stroke: live ? 'var(--series-1)' : 'var(--line-strong)',
          strokeWidth: live ? 2 : 1,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: live ? 'var(--series-1)' : 'var(--line-strong)' },
      });

      if (expanded === d.key) {
        d.agents.forEach((ag, ai) => {
          const col = ai % 3;
          const row = Math.floor(ai / 3);
          ns.push({
            id: `agent-${ag.slug}`,
            type: 'agent',
            position: { x: x - 190 + col * 185, y: agentTop + row * 92 },
            data: {
              label: locale === 'ar' ? ag.name_ar : ag.name,
              role: ag.role_title,
              status: ag.status,
              enabled: ag.enabled,
              cost: ag.cost_total_qar,
              onOpen: () => onOpenAgent(ag.slug),
            },
            draggable: false,
          });
          es.push({
            id: `e-${d.key}-${ag.slug}`,
            source: `dept-${d.key}`,
            target: `agent-${ag.slug}`,
            animated: ag.status === 'working',
            style: {
              stroke: ag.status === 'working' ? 'var(--series-1)' : 'var(--line)',
              strokeWidth: 1,
            },
          });
        });
      }
    });

    return { nodes: ns, edges: es };
  }, [expanded, hot, locale, onOpenAgent, org, toggle]);

  return (
    <div className="h-[clamp(520px,70dvh,820px)] overflow-hidden rounded-2xl border border-line bg-surface">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        fitView
        fitViewOptions={{ padding: 0.15, minZoom: 0.5 }}
        minZoom={0.25}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
        nodesConnectable={false}
        nodesDraggable={false}
      >
        <Background color="var(--line)" gap={22} size={1} />
        <Controls showInteractive={false} position={locale === 'ar' ? 'bottom-left' : 'bottom-right'} />
      </ReactFlow>
    </div>
  );
}

export function StatusLegend() {
  const { t } = useI18n();
  const statuses = ['idle', 'working', 'reviewing', 'waiting_approval', 'completed', 'failed', 'paused'];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
      {statuses.map((s) => (
        <li key={s} className="flex items-center gap-1.5 text-ink-2">
          <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOUR[s] }} aria-hidden />
          {t(`status.${s}`)}
        </li>
      ))}
    </ul>
  );
}

export { STATUS_COLOUR };
