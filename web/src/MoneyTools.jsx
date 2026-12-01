import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { fetchAll, rs } from './util'
import ExportBar from './Export'
import { dmy } from './dates'
import { iso } from './expcommon'

// Three owner screens for Insights: supplier payments due, search by medicine, money received and paid.
const lc = (s) => String(s || '').toLowerCase()
const todayIso = () => iso(new Date())
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return iso(x) }
const diffDays = (a, b) => Math.round((new Date(a + 'T00:00:00') - new Date(b + 'T00:00:00')) / 864e5)
// Search box in the same look as the Stock screen
const SearchField = ({ value, onChange, placeholder, person }) => (
  <div className="searchbox sp">
    {person
      ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
      : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>}
    <input type="search" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" />
    {value && <button className="clear" onClick={() => onChange('')} aria-label="Clear">x</button>}
  </div>
)
const Empty = ({ t }) => <p className="muted pad" style={{ textAlign: 'center' }}>{t}</p>

// 1. Supplier payments due: every credit purchase bill with a balance, due N days after the date it was entered
export function SupplierDue({ parties }) {
  const [days, setDays] = useState(() => { try { return Number(localStorage.getItem('sb-due-days')) || 21 } catch { return 21 } })
  const [bills, setBills] = useState(null)
  const [entered, setEntered] = useState(new Map())
  const [show, setShow] = useState('all')
  const [open, setOpen] = useState({})
  useEffect(() => {
    let stale = false
    Promise.all([
      fetchAll('pending_bills', 'id,party_id,kind,bill_no,ref_no,bill_date,total,paid,balance', (q) => q.eq('kind', 'P')),
      fetchAll('ledger_entries', 'id,acc_id,d,vno', (q) => q.eq('kind', 'P')).catch(() => []),
    ]).then(([b, l]) => {
      if (stale) return
      setEntered(new Map(l.map((x) => [x.acc_id + '|' + String(x.vno || '').trim(), x.d])))
      setBills(b.filter((x) => Number(x.balance) > 0.5))
    }).catch(() => setBills([]))
    return () => { stale = true }
  }, [])
  const setD = (v) => { const n = Math.max(1, Math.min(365, Number(v) || 21)); setDays(n); try { localStorage.setItem('sb-due-days', String(n)) } catch { /* ignore */ } }
  const pm = useMemo(() => new Map(parties.map((p) => [p.id, p])), [parties])
  const today = todayIso()
  const list = useMemo(() => {
    if (!bills) return []
    const m = new Map()
    bills.forEach((b) => {
      const ent = entered.get(b.party_id + '|' + String(b.bill_no || '').trim()) || b.bill_date
      if (!ent) return
      const due = addDays(ent, days), left = diffDays(due, today)
      const g = m.get(b.party_id) || { id: b.party_id, name: (pm.get(b.party_id) || {}).name || 'Account ' + b.party_id, total: 0, over: 0, soon: 0, first: '9999', bills: [] }
      const bal = Number(b.balance)
      g.total += bal; if (left < 0) g.over += bal; else if (left <= 7) g.soon += bal
      if (due < g.first) g.first = due
      g.bills.push({ ...b, ent, due, left, bal }); m.set(b.party_id, g)
    })
    let all = [...m.values()].map((g) => ({ ...g, bills: g.bills.sort((a, b) => a.due.localeCompare(b.due)) }))
    if (show === 'over') all = all.filter((g) => g.over > 0)
    if (show === 'soon') all = all.filter((g) => g.soon > 0 || g.over > 0)
    return all.sort((a, b) => a.first.localeCompare(b.first))
  }, [bills, entered, days, show, pm, today])
  const tot = useMemo(() => list.reduce((s, g) => ({ a: s.a + g.total, o: s.o + g.over, w: s.w + g.soon }), { a: 0, o: 0, w: 0 }), [list])
  const build = () => ({
    title: 'Supplier payments due', subtitle: 'Due ' + days + ' days after the bill was entered | as on ' + dmy(today), filename: 'supplier-dues',
    columns: ['Supplier', 'Bill', 'Supplier invoice', 'Entered', 'Due on', 'Days left', 'Balance'],
    rows: list.flatMap((g) => g.bills.map((b) => [g.name, b.bill_no, b.ref_no || '', dmy(b.ent), dmy(b.due), b.left, Math.round(b.bal)])), bold: [], numCols: [5, 6],
  })
  return (
    <>
      <div className="qchips">
        {[['all', 'All'], ['soon', 'Overdue + next 7 days'], ['over', 'Overdue only']].map(([k, l]) => <button key={k} className={'qc' + (show === k ? ' on' : '')} onClick={() => setShow(k)}>{l}</button>)}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}>
        <span className="muted small">Pay within</span>
        <input type="number" inputMode="numeric" min="1" max="365" value={days} onChange={(e) => setD(e.target.value)} style={{ width: 64, padding: '9px 8px', fontSize: 16, textAlign: 'center', border: '1.5px solid var(--line, #d1d5db)', borderRadius: 12, background: 'var(--card)', color: 'inherit' }} />
        <span className="muted small">days of the date the bill was entered</span>
      </div>
      <div className="chartcard" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span>To pay <b>{rs(tot.a)}</b></span><span style={{ color: 'var(--bad)' }}>Overdue <b>{rs(tot.o)}</b></span><span>Next 7 days <b>{rs(tot.w)}</b></span>
      </div>
      {list.length > 0 && <ExportBar build={build} />}
      {!bills && <p className="muted pad">Loading...</p>}
      {bills && !list.length && <Empty t="No supplier bills waiting for payment" />}
      <ul className="list">{list.map((g) => (
        <li key={g.id} className={'card ' + (g.over > 0 ? 's-exp' : g.soon > 0 ? 's-soon' : '')}>
          <div className="row" onClick={() => setOpen({ ...open, [g.id]: !open[g.id] })} style={{ cursor: 'pointer' }}>
            <div className="info"><div className="name">{g.name}</div>
              <div className="meta"><span>{g.bills.length} bill{g.bills.length > 1 ? 's' : ''}</span><span>First due {dmy(g.first)}</span>{g.over > 0 && <span style={{ color: 'var(--bad)' }}>Overdue {rs(g.over)}</span>}</div></div>
            <div className="qty"><b>{rs(g.total)}</b><small>to pay</small></div>
          </div>
          {open[g.id] && <div style={{ padding: '0 12px 10px' }}>{g.bills.map((b) => (
            <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '5px 0', borderTop: '1px solid var(--line, #e5e7eb)' }}>
              <span className="small">{b.ref_no ? 'Inv ' + b.ref_no : 'Bill ' + b.bill_no}<br /><span className="muted">Entered {dmy(b.ent)} | due {dmy(b.due)}</span></span>
              <span style={{ textAlign: 'right' }}><b>{rs(b.bal)}</b><br /><span className="small" style={{ color: b.left < 0 ? 'var(--bad)' : b.left <= 7 ? 'var(--warn)' : 'var(--muted)' }}>{b.left < 0 ? -b.left + ' days late' : b.left === 0 ? 'due today' : b.left + ' days left'}</span></span>
            </div>))}</div>}
        </li>))}</ul>
    </>
  )
}

// 2. Search by medicine: who bought it (or which supplier sold it), when, at what rate
export function MedSearch() {
  const [q, setQ] = useState('')
  const [who, setWho] = useState('')   // customer or supplier name filter
  const [kind, setKind] = useState('S')
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const words = q.trim().split(/\s+/).filter(Boolean), pw = who.trim().split(/\s+/).filter(Boolean)
    if (words.join('').length < 2 && pw.join('').length < 2) { setRows(null); setErr(''); return }
    let stale = false
    const t = setTimeout(async () => {
      let r = supabase.from('sales_lines').select('id,d,bill_no,party,product,company,qty,free,rate,dis,amount,batch,kind,mrp').eq('kind', kind)
      words.forEach((w) => { r = r.ilike('product', '%' + w.replace(/[%_]/g, '') + '%') })
      pw.forEach((w) => { r = r.ilike('party', '%' + w.replace(/[%_]/g, '') + '%') })
      const { data, error } = await r.order('d', { ascending: false }).order('id', { ascending: false }).limit(300)
      if (stale) return
      if (error) { setErr(error.message); setRows([]) } else { setErr(''); setRows(data) }
    }, 350)
    return () => { stale = true; clearTimeout(t) }
  }, [q, who, kind])
  const sum = useMemo(() => {
    const rt = (rows || []).map((r) => Number(r.rate) || 0).filter((x) => x > 0)
    return (rows || []).reduce((s, r) => ({ ...s, q: s.q + (Number(r.qty) || 0), a: s.a + (Number(r.amount) || 0) }), { q: 0, a: 0, lo: rt.length ? Math.min(...rt) : 0, hi: rt.length ? Math.max(...rt) : 0, last: rt[0] || 0 })
  }, [rows])
  const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
  const build = () => ({
    title: (kind === 'S' ? 'Sold: ' : 'Bought: ') + q.trim() + (who.trim() ? ' | ' + who.trim() : ''), subtitle: 'Latest ' + (rows || []).length + ' lines', filename: 'medicine-search',
    columns: ['Date', 'Bill', kind === 'S' ? 'Customer' : 'Supplier', 'Medicine', 'Qty', 'Free', 'Rate', 'MRP', 'Disc %', 'Amount'],
    rows: (rows || []).map((r) => [dmy(r.d), r.bill_no || '', r.party || '', r.product, Number(r.qty) || 0, Number(r.free) || 0, r2(r.rate), r2(r.mrp), Number(r.dis) || 0, Math.round(Number(r.amount) || 0)]), bold: [], numCols: [4, 5, 6, 7, 8, 9],
  })
  return (
    <>
      <div className="qchips">
        {[['S', 'Sold to customers'], ['P', 'Bought from suppliers']].map(([k, l]) => <button key={k} className={'qc' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{l}</button>)}
      </div>
      <SearchField value={q} onChange={setQ} placeholder="Search medicine, e.g. dolo 650" />
      <SearchField value={who} onChange={setWho} person placeholder={kind === 'S' ? 'Customer name (optional)' : 'Supplier name (optional)'} />
      {err && <p className="muted small">{err}</p>}
      {rows === null && !err && <p className="muted small">Type at least 2 letters of the medicine or the name. You can type more than one word.</p>}
      {rows && rows.length > 0 && <>
        <div className="chartcard">Latest {rows.length} {rows.length === 300 ? '(more exist) ' : ''}lines: <b>{Math.round(sum.q).toLocaleString('en-IN')}</b> units, <b>{rs(sum.a)}</b>{sum.hi > 0 && <><br />Rate: latest <b>{r2(sum.last)}</b>, lowest <b>{r2(sum.lo)}</b>, highest <b>{r2(sum.hi)}</b></>}</div>
        <ExportBar build={build} />
      </>}
      {rows && !rows.length && !err && <Empty t="Nothing found" />}
      <ul className="list">{(rows || []).map((r) => (
        <li key={r.id} className="card"><div className="row static">
          <div className="info"><div className="name">{r.product}</div>
            <div className="meta"><span>{r.party || '-'}</span><span>{dmy(r.d)}</span>{r.bill_no && <span>Bill {r.bill_no}</span>}</div>
            <div className="meta"><span>Rate {r2(r.rate)}</span>{Number(r.mrp) > 0 && <span>MRP {r2(r.mrp)}</span>}{Number(r.dis) > 0 && <span>Disc {Number(r.dis)}%</span>}{r.batch && <span>Batch {r.batch}</span>}</div></div>
          <div className="qty"><b>{Number(r.qty) || 0}{Number(r.free) > 0 ? ' + ' + Number(r.free) : ''}</b><small>{rs(r.amount)}</small></div>
        </div></li>))}</ul>
    </>
  )
}

// 3. Money received from customers and paid to suppliers, newest first
export function MoneyInOut({ parties }) {
  const [kind, setKind] = useState('RS')
  const [period, setPeriod] = useState('7')
  const [rows, setRows] = useState(null)
  const [pays, setPays] = useState([])
  const pm = useMemo(() => new Map(parties.map((p) => [p.id, p])), [parties])
  const from = period === '1' ? todayIso() : addDays(todayIso(), -(Number(period) - 1))
  useEffect(() => {
    let stale = false; setRows(null)
    Promise.all([
      supabase.from('ledger_entries').select('id,acc_id,d,vno,ref,amount').eq('kind', kind).gte('d', from).order('d', { ascending: false }).order('id', { ascending: false }).limit(1000),
      supabase.from('bill_payments').select('acc_id,bill_no,paid_date,amount').gte('paid_date', from).limit(1000),
    ]).then(([l, b]) => { if (!stale) { setRows(l.data || []); setPays(b.data || []) } }).catch(() => { if (!stale) setRows([]) })
    return () => { stale = true }
  }, [kind, from])
  const items = useMemo(() => (rows || []).map((r) => ({
    ...r, name: (pm.get(r.acc_id) || {}).name || 'Account ' + r.acc_id,
    against: pays.filter((x) => x.acc_id === r.acc_id && x.paid_date === r.d).map((x) => x.bill_no).filter(Boolean),
  })), [rows, pays, pm])
  const total = items.reduce((s, r) => s + (Number(r.amount) || 0), 0)
  const recv = kind === 'RS'
  const build = () => ({
    title: recv ? 'Money received' : 'Payments to suppliers', subtitle: dmy(from) + ' to ' + dmy(todayIso()), filename: recv ? 'money-received' : 'supplier-payments',
    columns: ['Date', recv ? 'Customer' : 'Supplier', 'Receipt no', 'Cheque / ref', 'Against bills', 'Amount'],
    rows: items.map((r) => [dmy(r.d), r.name, r.vno || '', r.ref || '', r.against.join(', '), Math.round(Number(r.amount) || 0)]), bold: [], numCols: [5],
  })
  return (
    <>
      <div className="qchips">
        {[['RS', 'Received from customers'], ['PA', 'Paid to suppliers']].map(([k, l]) => <button key={k} className={'qc' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{l}</button>)}
      </div>
      <div className="qchips" style={{ marginTop: 6 }}>
        {[['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days']].map(([k, l]) => <button key={k} className={'qc' + (period === k ? ' on' : '')} onClick={() => setPeriod(k)}>{l}</button>)}
      </div>
      <div className="chartcard" style={{ marginTop: 8 }}>{recv ? 'Received' : 'Paid'}: <b>{rs(total)}</b> in {items.length} {recv ? 'receipts' : 'payments'}</div>
      {items.length > 0 && <ExportBar build={build} />}
      {!rows && <p className="muted pad">Loading...</p>}
      {rows && !items.length && <Empty t={recv ? 'No receipts in this period' : 'No payments in this period'} />}
      <ul className="list">{items.map((r) => (
        <li key={r.id} className="card"><div className="row static">
          <div className="info"><div className="name">{r.name}</div>
            <div className="meta"><span>{dmy(r.d)}</span>{r.vno && <span>{recv ? 'Receipt' : 'Voucher'} {r.vno}</span>}{r.ref && <span>Chq {r.ref}</span>}</div>
            {r.against.length > 0 && <div className="meta"><span>Against bills {r.against.join(', ')}</span></div>}</div>
          <div className="qty"><b style={{ color: recv ? 'var(--good)' : 'inherit' }}>{rs(r.amount)}</b></div>
        </div></li>))}</ul>
    </>
  )
}