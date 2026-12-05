'use client';

import Link from 'next/link';
import { useState } from 'react';

import {
  Badge, Button, Card, CardHead, Empty, ErrorNote, KeyValue, Loading, Note, PageHead, QualityTag,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentRunResult, PersonalBusiness } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const TONE: Record<string, 'critical' | 'warning' | 'neutral'> = {
  high: 'critical', medium: 'warning', low: 'neutral',
};
const SEVERITY_AR: Record<string, string> = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };
/** The company engine's own areas, as it reports them. */
const BIZ_AREA_AR: Record<string, string> = {
  inventory: 'المخزون', performance: 'الأداء', data: 'البيانات', finance: 'المالية',
  marketing: 'التسويق', sales: 'المبيعات', operations: 'التشغيل', strategy: 'الاستراتيجية',
  technology: 'التقنية', competitive: 'التنافسية',
};

export default function MyBusinessPage() {
  const { m, locale, formatMoney, formatNumber } = useI18n();
  const biz = useApi<PersonalBusiness>(`/me/business?lang=${locale}`);
  const [result, setResult] = useState<AgentRunResult | null>(null);

  const askManager = useAction(async () => {
    const res = await post<AgentRunResult>('/me/team/business-manager/run', { locale });
    setResult(res);
    biz.reload();
  });

  if (biz.loading && !biz.data) return <Loading />;
  if (!biz.data) return <ErrorNote error={biz.error} />;
  const b = biz.data;
  const created = (result?.computed?.tasks_created as PersonalBusiness['tasks_created']) ?? b.tasks_created;

  return (
    <>
      <PageHead
        title={m('My business', 'أعمالي')}
        subtitle={m(
          'Elegant Baby, read from the company side of the system. Nothing here changes the business — it only tells you what needs you.',
          'إيليجانت بيبي، مقروءة من جانب الشركة في النظام. لا شيء هنا يغيّر الأعمال — إنما يخبرك بما يحتاجك.',
        )}
        right={
          <div className="flex gap-2">
            <Link href="/command">
              <Button variant="quiet">
                <Icon name="brain" size={15} /> {m('The company OS', 'نظام الشركة')}
              </Button>
            </Link>
            <Button variant="primary" loading={askManager.pending} onClick={() => askManager.run()}>
              <Icon name="cart" size={15} />
              {m('Ask the Business Manager', 'اسأل مدير الأعمال')}
            </Button>
          </div>
        }
      />

      <ErrorNote error={biz.error || askManager.error} />

      {b.configured === false ? (
        <Note tone="warning">
          {m(
            'No business is set up yet, so there is nothing to read.',
            'لا توجد أعمال مُهيّأة بعد، فلا شيء يُقرأ.',
          )}{' '}
          {b.note ?? ''}
        </Note>
      ) : null}

      {result ? (
        <Card className="mt-5">
          <div className="px-5 py-4">
            <p className="text-[15px] leading-relaxed text-ink">{result.envelope.summary}</p>
            <p className="mt-2 text-xs text-ink-3">
              {result.simulated
                ? m(
                    'Composed offline from the company data — every figure is computed.',
                    'رُكّب محلياً من بيانات الشركة — كل رقم محسوب.',
                  )
                : m(
                    `Written by ${result.provider} · ${formatMoney(result.cost_qar)}`,
                    `كتبه ${result.provider} · ${formatMoney(result.cost_qar)}`,
                  )}
            </p>
          </div>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead
            title={m('What the business needs from you', 'ما تحتاجه الأعمال منك')}
            subtitle={m(
              'Each flag carries the number it came from. A flag with no evidence is not shown.',
              'كل ملاحظة تحمل الرقم الذي جاءت منه. وما لا دليل عليه لا يُعرض.',
            )}
            right={<Badge tone={b.flag_count ? 'warning' : 'good'}>{formatNumber(b.flag_count ?? 0)}</Badge>}
          />
          {b.flags?.length ? (
            <ul className="divide-y divide-line">
              {b.flags.map((f, i) => (
                <li key={i} className="px-5 py-3">
                  <div className="flex flex-wrap items-start gap-2">
                    <Badge tone={TONE[f.severity] ?? 'neutral'}>
                      {m(f.severity, SEVERITY_AR[f.severity] ?? f.severity)}
                    </Badge>
                    <Badge tone="info">{m(f.area, BIZ_AREA_AR[f.area] ?? f.area)}</Badge>
                    <p className="min-w-0 flex-1 text-sm text-ink">{f.statement}</p>
                  </div>
                  <p className="mt-1 text-xs text-ink-3">
                    {m('Evidence', 'الدليل')}: {f.evidence}
                    {f.owner_agent ? m(` · owned by ${f.owner_agent}`, ` · يتولاها ${f.owner_agent}`) : ''}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              {m(
                'Nothing is flagged against the business right now.',
                'لا ملاحظات على الأعمال في الوقت الحالي.',
              )}
            </Empty>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHead
              title={m('Against competitors', 'مقابل المنافسين')}
              right={<QualityTag quality={b.data_quality} />}
            />
            {b.competitive ? (
              <dl className="px-5 py-3">
                <KeyValue label={m('Your score', 'درجتك')}>
                  {b.competitive.us_total === null
                    ? m('Not scored yet', 'لم تُقيَّم بعد')
                    : formatNumber(b.competitive.us_total)}
                </KeyValue>
                <KeyValue label={m('Evidence behind it', 'الدليل وراءها')}>
                  {b.competitive.us_coverage === null
                    ? '—'
                    : `${formatNumber(Math.round(b.competitive.us_coverage))}%`}
                </KeyValue>
                <KeyValue label={m('Leader', 'المتصدر')}>{b.competitive.leader_name ?? '—'}</KeyValue>
                <KeyValue label={m('Their score', 'درجته')}>
                  {b.competitive.leader_total === null ? '—' : formatNumber(b.competitive.leader_total)}
                </KeyValue>
                <KeyValue label={m('Gap', 'الفارق')}>
                  {b.competitive.gap === null ? '—' : formatNumber(b.competitive.gap)}
                </KeyValue>
              </dl>
            ) : (
              <p className="px-5 py-4 text-sm text-ink-3">
                {m('No competitive scoring available.', 'لا تقييم تنافسي متاح.')}
              </p>
            )}
          </Card>

          <Card>
            <CardHead
              title={m('Waiting for your approval', 'بانتظار موافقتك')}
              subtitle={m(
                'Nothing is spent or published until you say so.',
                'لا يُصرف شيء ولا يُنشر شيء حتى تقول أنت.',
              )}
              right={<Badge tone={b.approvals_waiting?.length ? 'warning' : 'good'}>
                {formatNumber(b.approvals_waiting?.length ?? 0)}
              </Badge>}
            />
            {b.approvals_waiting?.length ? (
              <ul className="divide-y divide-line">
                {b.approvals_waiting.map((a) => (
                  <li key={a.approval_id} className="px-5 py-3">
                    <p className="text-sm text-ink">{a.title}</p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      {a.kind} · {formatMoney(a.estimated_cost_qar)} ·{' '}
                      {m(`waiting ${Math.round(a.waiting_hours)}h`,
                         `تنتظر ${Math.round(a.waiting_hours)} ساعة`)}
                    </p>
                  </li>
                ))}
                <li className="px-5 py-3">
                  <Link href="/approvals">
                    <Button size="sm" variant="quiet">{m('Decide on these →', 'اتخذ قراراً ←')}</Button>
                  </Link>
                </li>
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-ink-3">{m('Nothing is waiting.', 'لا شيء ينتظر.')}</p>
            )}
          </Card>
        </div>
      </div>

      {created?.length ? (
        <Card className="mt-5">
          <CardHead
            title={m('Put on your list', 'أُضيف إلى قائمتك')}
            subtitle={m(
              'These arrive in your inbox, not your plan — you accept them before they take a slot.',
              'تصل إلى صندوق واردك لا إلى خطتك — تقبلها أنت قبل أن تأخذ وقتاً.',
            )}
          />
          <ul className="divide-y divide-line">
            {created.map((x, i) => (
              <li key={i} className="px-5 py-3">
                <p className="text-sm text-ink">{x.title}</p>
                <p className="mt-0.5 text-xs text-ink-3">
                  {m(x.severity, SEVERITY_AR[x.severity] ?? x.severity)} · {x.evidence}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Note>
        {b.note ?? m(
          'The bridge from the company system runs one way: it reads the business and can put a task in your inbox. It never writes to the business, spends money or sends anything.',
          'الجسر من نظام الشركة يسير في اتجاه واحد: يقرأ الأعمال ويستطيع وضع مهمة في صندوق واردك. ولا يكتب في الأعمال ولا يصرف مالاً ولا يرسل شيئاً.',
        )}
      </Note>
    </>
  );
}
