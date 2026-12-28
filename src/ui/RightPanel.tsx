import { useState, type CSSProperties } from 'react';
import {
  RACE_CSS, SPECIES, SPECIES_ORDER, fmtNum, type RaceId,
} from '../core/constants';
import type { CivInfo, EventType, HistoryEvent, SelectionInfo } from '../core/types';
import { engine, useSnapshot } from './store';
import { Icon } from './Icons';

type Tab = 'overview' | 'civs' | 'events';

const EVENT_ICON: Record<EventType, string> = {
  founded: 'crown', city: 'users2', war: 'sword', battle: 'sword', captured: 'shield',
  peace: 'heart', alliance: 'users', trade: 'coins', revolt: 'fire', destroyed: 'fire',
  disaster: 'volcano', meteor: 'meteor', volcano: 'volcano', lightning: 'lightning',
  earthquake: 'earthquake', divine: 'bless', ruler: 'crown', starve: 'leaf', capital: 'star', tech: 'star',
};

function eventColor(type: EventType): string {
  switch (type) {
    case 'war': case 'battle': case 'captured': case 'destroyed': case 'revolt': return '#ff6b6b';
    case 'peace': case 'alliance': case 'trade': return '#5fe39a';
    case 'founded': case 'capital': case 'ruler': case 'tech': case 'divine': return '#f6c453';
    case 'disaster': case 'meteor': case 'volcano': case 'lightning': case 'earthquake': case 'starve': return '#ff9a4d';
    default: return '#8fb4ff';
  }
}

function raceName(r: RaceId): string {
  return SPECIES[r]?.plural || r;
}

function SelectionCard({ sel }: { sel: SelectionInfo }) {
  return (
    <div className="selection-card" style={sel.color ? { borderColor: `${sel.color}66` } : undefined}>
      <div className="sc-head">
        <span className="sc-ico" style={{ background: sel.color ? `${sel.color}26` : undefined, color: sel.color || '#f6c453' }}>
          <Icon name={sel.icon || 'inspect'} size={19} />
        </span>
        <div className="sc-titles">
          <span className="sc-title">{sel.title}</span>
          <span className="sc-sub">{sel.subtitle}</span>
        </div>
        <button className="sc-close" onClick={() => engine.clearSelection()} title="Снять выделение (Esc)">
          <Icon name="close" size={14} />
        </button>
      </div>
      {sel.hp && (
        <div className="hp-row">
          <Icon name="heart" size={13} />
          <div className="bar hp-bar">
            <i style={{ width: `${Math.max(0, Math.min(100, (sel.hp.cur / Math.max(1, sel.hp.max)) * 100))}%` }} />
          </div>
          <span className="hp-val">{Math.round(sel.hp.cur)} / {Math.round(sel.hp.max)}</span>
        </div>
      )}
      {sel.rows.length > 0 && (
        <div className="sc-rows">
          {sel.rows.map((r, i) => (
            <div className="sc-row" key={i}>
              <span className="k">{r.label}</span>
              <span className="v" style={r.color ? { color: r.color } : undefined}>{r.value}</span>
            </div>
          ))}
        </div>
      )}
      {sel.tags && sel.tags.length > 0 && (
        <div className="sc-tags">
          {sel.tags.map((t, i) => (
            <span className="tag" key={i}>{t}</span>
          ))}
        </div>
      )}
      {sel.sections && sel.sections.length > 0 && (
        <div className="sc-sections">
          {sel.sections.map((sec, si) => (
            <div className="sc-sec" key={si}>
              <div className="sc-sec-title">{sec.title}</div>
              {sec.rows.map((r, ri) => (
                <div className="sc-row" key={ri}>
                  <span className="k">{r.label}</span>
                  <span className="v" style={r.color ? { color: r.color } : undefined}>{r.value}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Overview() {
  const s = useSnapshot();
  const st = s.stats;
  const maxSpec = Math.max(1, ...st.species.map((x) => x.count));
  const topBiomes = st.biomes.filter((b) => b.pct >= 0.4).slice(0, 9);
  return (
    <div className="tab-body">
      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-ico gold"><Icon name="users" size={16} /></span>
          <span className="stat-num">{fmtNum(st.pop)}</span>
          <span className="stat-lbl">Население</span>
        </div>
        <div className="stat-card">
          <span className="stat-ico blue"><Icon name="crown" size={16} /></span>
          <span className="stat-num">{st.civs}</span>
          <span className="stat-lbl">Государства</span>
        </div>
        <div className="stat-card">
          <span className="stat-ico green"><Icon name="users2" size={16} /></span>
          <span className="stat-num">{st.cities}</span>
          <span className="stat-lbl">Города</span>
        </div>
        <div className="stat-card">
          <span className="stat-ico orange"><Icon name="paw" size={16} /></span>
          <span className="stat-num">{fmtNum(st.animals)}</span>
          <span className="stat-lbl">Животные</span>
        </div>
        <div className="stat-card">
          <span className="stat-ico teal"><Icon name="tree" size={16} /></span>
          <span className="stat-num">{fmtNum(st.trees)}</span>
          <span className="stat-lbl">Деревья</span>
        </div>
        <div className="stat-card">
          <span className="stat-ico violet"><Icon name="world" size={16} /></span>
          <span className="stat-num">{Math.round(st.landPct)}%</span>
          <span className="stat-lbl">Суша</span>
        </div>
      </div>

      {(s.counts.volcanoes > 0 || s.counts.fires > 0 || s.counts.storms > 0) && (
        <div className="alert-row">
          {s.counts.volcanoes > 0 && <span className="alert-chip danger"><Icon name="volcano" size={13} /> Вулканы: {s.counts.volcanoes}</span>}
          {s.counts.fires > 0 && <span className="alert-chip danger"><Icon name="fire" size={13} /> Пожары: {s.counts.fires}</span>}
          {s.counts.storms > 0 && <span className="alert-chip blue"><Icon name="storm" size={13} /> Грозы</span>}
        </div>
      )}

      <div className="section-title">
        <span>Обитатели</span>
        <small>всего {fmtNum(st.pop + st.animals)}</small>
      </div>
      <div className="bars-list">
        {SPECIES_ORDER.map((sp) => {
          const row = st.species.find((x) => x.species === sp);
          const count = row?.count || 0;
          const def = SPECIES[sp];
          return (
            <div className={`bar-row ${count === 0 ? 'empty' : ''}`} key={sp}>
              <span className="bar-ico" style={{ color: RACE_CSS[sp] || '#9bd36b' }}>
                <Icon name={sp} size={15} />
              </span>
              <span className="bar-name">{def.plural}</span>
              <div className="bar">
                <i style={{ width: `${(count / maxSpec) * 100}%`, background: RACE_CSS[sp] || '#9bd36b' }} />
              </div>
              <span className="bar-val">{fmtNum(count)}</span>
            </div>
          );
        })}
      </div>

      <div className="section-title">
        <span>Биомы</span>
        <small>доля суши и океана</small>
      </div>
      <div className="bars-list">
        {topBiomes.map((b) => (
          <div className="bar-row" key={b.biome}>
            <span className="bar-dot" style={{ background: b.color }} />
            <span className="bar-name">{b.name}</span>
            <div className="bar">
              <i style={{ width: `${Math.min(100, b.pct * (100 / Math.max(1, topBiomes[0].pct)))}%`, background: b.color }} />
            </div>
            <span className="bar-val">{b.pct < 1 ? b.pct.toFixed(1) : Math.round(b.pct)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function relationLabel(r: CivInfo['relations'][number]): { text: string; cls: string } {
  if (r.state === 'war') return { text: 'Война', cls: 'war' };
  if (r.state === 'alliance') return { text: 'Союз', cls: 'ally' };
  if (r.state === 'truce') return { text: 'Перемирие', cls: 'truce' };
  if (r.op >= 25) return { text: 'Дружба', cls: 'friend' };
  if (r.op <= -25) return { text: 'Вражда', cls: 'foe' };
  return { text: 'Нейтралитет', cls: 'neutral' };
}

function CivDetail({ civ, all }: { civ: CivInfo; all: CivInfo[] }) {
  const pct = (v: number, max: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  return (
    <div className="civ-detail">
      <div className="cd-banner" style={{ background: `linear-gradient(135deg, ${civ.color}38, transparent 70%)`, borderColor: `${civ.color}55` }}>
        <div className="cd-name">{civ.name}</div>
        <div className="cd-ruler">{civ.title} {civ.ruler}</div>
        <div className="cd-sub">{raceName(civ.race)} · основано в день {civ.foundedDay + 1}</div>
      </div>
      <div className="cd-stats">
        <div className="cd-stat"><b>{fmtNum(civ.pop)}</b><span>население</span></div>
        <div className="cd-stat"><b>{civ.soldiers}</b><span>воинов</span></div>
        <div className="cd-stat"><b>{civ.cities.length}</b><span>городов</span></div>
        <div className="cd-stat"><b>{fmtNum(civ.gold)}</b><span>золота</span></div>
      </div>
      <div className="cd-bars">
        <div className="cd-bar-row">
          <span>Культура</span>
          <div className="bar"><i style={{ width: pct(civ.culture, 100), background: '#c084fc' }} /></div>
          <b>{civ.culture}</b>
        </div>
        <div className="cd-bar-row">
          <span>Технологии</span>
          <div className="bar"><i style={{ width: pct(civ.tech, 20), background: '#38bdf8' }} /></div>
          <b>{civ.tech}</b>
        </div>
        <div className="cd-bar-row">
          <span>Агрессия</span>
          <div className="bar"><i style={{ width: pct(civ.aggression, 1), background: '#fb7185' }} /></div>
          <b>{Math.round(civ.aggression * 100)}%</b>
        </div>
      </div>
      <div className="cd-res">
        <span><Icon name="leaf" size={12} /> Еда {fmtNum(civ.food)}</span>
        <span><Icon name="tree" size={12} /> Дерево {fmtNum(civ.wood)}</span>
        <span><Icon name="mountain" size={12} /> Камень {fmtNum(civ.stone)}</span>
      </div>

      <div className="section-title"><span>Города</span><small>{civ.cities.length}</small></div>
      <div className="city-list">
        {civ.cities.map((c) => (
          <button
            className="city-row"
            key={c.id}
            onClick={() => engine.focusOn(c.x, c.y)}
            title="Показать город на карте"
          >
            <span className="city-mark" style={{ background: civ.color }} />
            <span className="city-name">
              {c.name}
              {c.capital && <em><Icon name="star" size={10} /> столица</em>}
            </span>
            <span className="city-pop"><Icon name="users" size={11} /> {fmtNum(c.pop)}</span>
            <span className="city-lvl">ур. {c.level}</span>
          </button>
        ))}
      </div>

      {civ.relations.length > 0 && (
        <>
          <div className="section-title"><span>Отношения</span><small>дипломатия</small></div>
          <div className="rel-list">
            {civ.relations.map((r) => {
              const other = all.find((c) => c.id === r.civId);
              const lb = relationLabel(r);
              return (
                <div className="rel-row" key={r.civId}>
                  <span className="rel-dot" style={{ background: other?.color || '#888' }} />
                  <span className="rel-name">{other?.name || 'Неизвестно'}</span>
                  {r.trade && <span className="rel-trade" title="Торговля"><Icon name="coins" size={12} /></span>}
                  <span className={`rel-state ${lb.cls}`}>{lb.text}</span>
                  <span className="rel-op">{r.op > 0 ? '+' : ''}{r.op}</span>
                </div>
              );
            })}
          </div>
        </>
      )}

      {civ.history.length > 0 && (
        <>
          <div className="section-title"><span>Летопись</span><small>события</small></div>
          <div className="civ-history">
            {civ.history.slice(-6).reverse().map((ev) => (
              <div className="ch-row" key={ev.id}>
                <span className="ch-day">д. {ev.day + 1}</span>
                <span className="ch-text">{ev.text}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Civs() {
  const s = useSnapshot();
  const alive = s.civs.filter((c) => c.alive);
  const fallen = s.civs.filter((c) => !c.alive);
  const selected = s.civs.find((c) => c.id === s.selectedCivId) || null;

  if (alive.length === 0 && fallen.length === 0) {
    return (
      <div className="tab-body empty-state">
        <span className="es-ico"><Icon name="crown" size={30} /></span>
        <b>Мир ещё безлюден</b>
        <p>Выберите категорию «Расы» слева и призовите людей, эльфов, гномов или орков. Странники сами найдут место, соберут ресурсы и построят первую ратушу.</p>
        <button className="btn gold" onClick={() => { engine.setCategory('races'); engine.setTool('human'); }}>
          <Icon name="users" size={15} /> Призвать людей
        </button>
      </div>
    );
  }

  return (
    <div className="tab-body">
      <div className="civ-list">
        {alive
          .slice()
          .sort((a, b) => b.pop - a.pop)
          .map((c) => {
            const active = s.selectedCivId === c.id;
            const wars = c.relations.filter((r) => r.state === 'war').length;
            return (
              <button
                key={c.id}
                className={`civ-row ${active ? 'active' : ''}`}
                style={{ '--civ-color': c.color } as CSSProperties}
                onClick={() => engine.selectCiv(active ? null : c.id)}
              >
                <span className="civ-flag" style={{ background: c.color }}>
                  <Icon name={c.race} size={15} />
                </span>
                <span className="civ-main">
                  <span className="civ-name">{c.name}</span>
                  <span className="civ-meta">{raceName(c.race)} · {c.cities.length} гор. · {fmtNum(c.pop)} чел.</span>
                </span>
                {c.atWar && (
                  <span className="civ-war" title={`В состоянии войны: ${wars}`}>
                    <Icon name="sword" size={13} />
                  </span>
                )}
                <span className="civ-army" title="Воины"><Icon name="shield" size={12} /> {c.soldiers}</span>
              </button>
            );
          })}
      </div>

      {selected && <CivDetail civ={selected} all={s.civs} />}

      {fallen.length > 0 && (
        <details className="fallen">
          <summary>Павшие государства ({fallen.length})</summary>
          {fallen.map((c) => (
            <div className="fallen-row" key={c.id}>
              <span className="rel-dot" style={{ background: c.color }} />
              <span>{c.name}</span>
              <small>{raceName(c.race)}</small>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function EventRow({ ev, onPick }: { ev: HistoryEvent; onPick: (e: HistoryEvent) => void }) {
  const color = ev.color || eventColor(ev.type);
  const clickable = ev.x !== undefined && ev.y !== undefined;
  return (
    <button
      className={`event-row ${clickable ? 'clickable' : ''}`}
      onClick={() => clickable && onPick(ev)}
      title={clickable ? 'Показать место события' : undefined}
    >
      <span className="event-ico" style={{ color, background: `${color}1f` }}>
        <Icon name={EVENT_ICON[ev.type] || 'dot'} size={14} />
      </span>
      <span className="event-body">
        <span className="event-text">{ev.text}</span>
        <span className="event-day">День {ev.day + 1}</span>
      </span>
    </button>
  );
}

function Events() {
  const s = useSnapshot();
  if (s.events.length === 0) {
    return (
      <div className="tab-body empty-state">
        <span className="es-ico"><Icon name="book" size={30} /></span>
        <b>Летопись пуста</b>
        <p>События мира — основания городов, войны, союзы и катастрофы — появятся здесь.</p>
      </div>
    );
  }
  return (
    <div className="tab-body">
      <div className="events-list">
        {s.events.map((ev) => (
          <EventRow key={ev.id} ev={ev} onPick={(e) => { engine.focusOn(e.x!, e.y!); }} />
        ))}
      </div>
    </div>
  );
}

export function RightPanel() {
  const s = useSnapshot();
  const [tab, setTab] = useState<Tab>('overview');
  const sel = s.selection;

  return (
    <aside className="right-panel glass">
      {sel && <SelectionCard sel={sel} />}

      <div className="rp-tabs">
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>
          <Icon name="world" size={14} /> Обзор
        </button>
        <button className={tab === 'civs' ? 'active' : ''} onClick={() => setTab('civs')}>
          <Icon name="crown" size={14} /> Царства
          {s.stats.civs > 0 && <span className="tab-badge">{s.stats.civs}</span>}
        </button>
        <button className={tab === 'events' ? 'active' : ''} onClick={() => setTab('events')}>
          <Icon name="book" size={14} /> События
        </button>
      </div>

      <div className="rp-content">
        {tab === 'overview' && <Overview />}
        {tab === 'civs' && <Civs />}
        {tab === 'events' && <Events />}
      </div>
    </aside>
  );
}
