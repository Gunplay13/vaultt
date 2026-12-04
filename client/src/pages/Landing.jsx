import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ThemeBar } from '../theme.jsx';
import Logo from '../components/Logo.jsx';
import Ticker from '../components/Ticker.jsx';
import FeeCalculator from '../components/FeeCalculator.jsx';
import OnboardingVideo from '../components/OnboardingVideo.jsx';

const NAV = [['services', 'Services'], ['fees', 'Fees'], ['logistics', 'Logistics'], ['trust', 'Trust'], ['insights', 'Guides'], ['faq', 'FAQ'], ['contact', 'Contact']];
const COMPLIANCE = {
  companyName: import.meta.env.VITE_COMPANY_NAME || 'Legal entity name pending verification',
  companyNumber: import.meta.env.VITE_COMPANY_NUMBER || 'Pending Companies House verification',
  registeredOffice: import.meta.env.VITE_REGISTERED_OFFICE || 'Pending registered-office verification',
  vatNumber: import.meta.env.VITE_VAT_NUMBER || 'Not registered / pending verification',
  icoNumber: import.meta.env.VITE_ICO_NUMBER || 'Pending ICO verification',
  amlSupervisor: import.meta.env.VITE_AML_SUPERVISOR || 'Pending AML supervisor verification',
  mlro: import.meta.env.VITE_MLRO_NAME || 'Pending MLRO appointment',
  carriers: import.meta.env.VITE_ARMOUR_CARRIERS || 'Contracted carriers pending publication',
  xrfPartner: import.meta.env.VITE_XRF_PARTNER || 'Independent assay partner pending approval',
  auditor: import.meta.env.VITE_VAULT_AUDITOR || 'Independent vault auditor pending approval',
  insuranceBroker: import.meta.env.VITE_INSURANCE_BROKER || 'Insurance broker pending approval',
  insurer: import.meta.env.VITE_INSURER || 'Insurer and confirmed limits pending approval',
  officeAddress: import.meta.env.VITE_OFFICE_ADDRESS || 'Address pending verification',
  contactEmail: import.meta.env.VITE_CONTACT_EMAIL || 'Email pending verification',
  contactPhone: import.meta.env.VITE_CONTACT_PHONE || 'Phone pending verification'
};

const SERVICES = [
  ['Allocated Gold & Bullion', 'Individually allocated bars and legal-tender coins held in dedicated UK compartments, listed by serial number.'],
  ['Strategic Minerals Custody', 'Climate-controlled warehousing for rare earths, platinum group metals and concentrates, with assay documentation.'],
  ['Corporate & Escrow Vaults', 'Multi-signatory corporate accounts with GBP and USD settlement for scaling businesses.']
];

const STEPS = [['Instruct', 'Submit a release request in the portal. Authorised signatories confirm by a second factor.'], ['Verify', 'Identity, destination and sanctions checks. Serial numbers are matched to your bar list.'], ['Release', 'Collect in person at a vault, or dispatch with an insured armoured carrier on a tracked route.'], ['Confirm', 'A signed handover receipt is added to your documents and the holding is closed on the ledger.']];

const TURNAROUND = [['Collect at vault', '2 business days', 'By appointment; photo ID required'], ['UK insured delivery', '3 to 5 business days', 'Signature on delivery; value-limited by cover'], ['International delivery', 'Quoted per consignment', 'Export / customs documentation required'], ['Sell-back / liquidation', 'Quoted at time of request', 'Priced against the prevailing market']];

const INSIGHTS = [
  ['Allocated vs unallocated gold', 'Allocated metal is specific, identified bars held for you as bailor and not the custodian’s assets. Unallocated metal is a pooled claim on the custodian: cheaper, but you are an unsecured creditor. Ask for the serial-level bar list, the date of the last independent audit, and the custody agreement wording. If a provider cannot show all three, treat the metal as unallocated.'],
  ['UK Capital Gains Tax on sovereigns and Britannias', 'UK legal-tender coins such as gold Sovereigns and Britannias have generally been exempt from Capital Gains Tax. Bars and most foreign coins are not, so gains above the annual exempt amount may be taxable. Investment gold is generally VAT-exempt; silver, platinum and palladium usually carry VAT. Rules change: check HMRC guidance or a tax adviser. This is general information, not tax advice.'],
  ['Supply-chain security for strategic minerals', 'For rare earths and concentrates, value depends on provenance and quality, not just weight. Look for chain-of-custody records, independent sampling and assay at intake, storage suited to the material, and responsible-sourcing due diligence on origin and sanctions exposure. Confirm how the insurer values the material and whether the policy covers degradation.'],
  ['How to check a vault operator before you deposit', 'Look the company up on Companies House (age, directors, filed accounts). Ask the insurance broker, not the vault, to confirm cover and limits in writing. Request the latest independent audit summary and AML supervisor details. Start small and test a withdrawal before committing more. Be wary of guaranteed returns or pressure to fund quickly.']
];

const FAQ = [
  ['Are my holdings segregated from company assets?', 'Allocated holdings are recorded against your Vault ID and serial numbers, separate from the operator’s own assets.'],
  ['Can I fund in both GBP and USD?', 'Yes. You can pay by card, PayPal, Bitcoin, and (in USD) Cash App Pay. Cash App and Bitcoin payments cannot be reversed once sent.'],
  ['How quickly can I access the portal?', 'Immediately after you create an account. Your balance updates when the payment provider confirms your payment.'],
  ['Can businesses open corporate accounts?', 'Yes. Choose Corporate / SME when you sign up and add your company name.']
];

const Section = ({ id, alt, children }) => (
  <section id={id} className={'py-16 ' + (alt ? 'border-y border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900' : '')}>
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">{children}</div>
  </section>
);
const Head = ({ eyebrow, title, sub }) => (
  <div className="mb-10 max-w-2xl"><p className="eyebrow">{eyebrow}</p><h2 className="h2">{title}</h2>{sub && <p className="muted mt-2">{sub}</p>}</div>
);

function Contact() {
  const [f, setF] = useState({ name: '', email: '', phone: '', message: '' });
  const [msg, setMsg] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    try { await api.post('/contact', f); setMsg({ ok: true, t: `Thank you, ${f.name}. Our team has received your inquiry.` }); setF({ name: '', email: '', phone: '', message: '' }); }
    catch (err) { setMsg({ ok: false, t: err.message }); }
  }
  return (
    <form onSubmit={submit} className="card space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="cn">Full name</label><input id="cn" className="input" required value={f.name} onChange={set('name')} /></div>
        <div><label className="label" htmlFor="ce">Email</label><input id="ce" type="email" className="input" required value={f.email} onChange={set('email')} /></div>
      </div>
      <div><label className="label" htmlFor="cp">Phone / WhatsApp</label><input id="cp" className="input" value={f.phone} onChange={set('phone')} /></div>
      <div><label className="label" htmlFor="cm">Storage or mineral requirements</label><textarea id="cm" rows={3} className="input" required value={f.message} onChange={set('message')} /></div>
      <button className="btn-dark">Request consultation</button>
      {msg && <p role="status" className={'rounded-xl border px-4 py-2.5 text-sm font-medium ' + (msg.ok ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-red-300 bg-red-50 text-red-800')}>{msg.t}</p>}
    </form>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const [open, setOpen] = useState(null);
  const [menu, setMenu] = useState(false);
  const portal = user ? (user.role === 'admin' ? '/admin' : '/portal') : null;

  return (
    <div>
      <Ticker />
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <a href="#top"><Logo /></a>
          <nav className="hidden items-center gap-5 text-sm font-medium lg:flex">
            {NAV.map(([id, l]) => <a key={id} href={'#' + id} className="hover:text-amber-600">{l}</a>)}
            <Link to="/reserves" className="font-semibold text-amber-700 hover:underline dark:text-amber-400">Reserves</Link>
            <Link to="/status" className="hover:text-amber-600">Status</Link>
          </nav>
          <div className="flex items-center gap-2.5">
            <div className="hidden sm:block"><ThemeBar /></div>
            {portal ? <Link to={portal} className="btn-gold">My portal</Link> : <>
              <Link to="/login" className="btn-ghost hidden sm:inline-flex">Log in</Link>
              <Link to="/signup" className="btn-gold">Create account</Link></>}
            <button className="btn-ghost lg:!hidden !px-3" aria-label="Menu" onClick={() => setMenu(!menu)}>☰</button>
          </div>
        </div>
        {menu && <div className="space-y-2 border-t border-slate-200 px-4 py-3 text-sm font-medium dark:border-slate-800 lg:hidden">
          {NAV.map(([id, l]) => <a key={id} href={'#' + id} onClick={() => setMenu(false)} className="block py-1">{l}</a>)}
          <Link to="/reserves" className="block py-1 font-semibold text-amber-700">Proof of Reserves</Link>
          <Link to="/status" className="block py-1">System Status</Link>
          <div className="pt-2 sm:hidden"><ThemeBar /></div></div>}
      </header>

      <section id="top" className="bg-[#0B1120] py-16 text-white lg:py-24" style={{ backgroundImage: 'radial-gradient(at 85% 15%, rgba(245,158,11,.16), transparent 52%), radial-gradient(at 10% 85%, rgba(56,189,248,.08), transparent 48%)' }}>
        <div className="mx-auto max-w-7xl space-y-6 px-4 sm:px-6 lg:px-8">
          <span className="inline-block rounded-full border border-amber-400/35 bg-amber-500/15 px-3.5 py-1.5 text-xs font-semibold text-amber-300">UK bullion &amp; mineral custody</span>
          <h1 className="max-w-4xl text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl" style={{ fontFamily: 'var(--font-display)' }}>
            Secure high-value gold &amp; strategic minerals in <span className="text-amber-400">protected UK vaults</span>
          </h1>
          <p className="max-w-2xl text-lg text-slate-300">Segregated bullion storage, strategic mineral warehousing and corporate escrow vaults, with GBP and USD settlement, live Proof of Reserves, and a client portal to track every holding and payment.</p>
          <div className="flex flex-wrap gap-3">
            <Link to={portal || '/signup'} className="btn-gold !px-6 !py-3.5">{portal ? 'Open my portal' : 'Create vault account'}</Link>
            {!portal && <Link to="/login" className="inline-flex items-center rounded-xl border border-slate-600 px-6 py-3.5 text-sm font-semibold hover:bg-slate-800">Client portal log in</Link>}
            <Link to="/reserves" className="inline-flex items-center rounded-xl border border-amber-400/50 px-5 py-3.5 text-sm font-semibold text-amber-300 hover:bg-amber-500/10">Proof of Reserves →</Link>
          </div>
          <p className="text-xs text-slate-400">Pay by card · PayPal · Bitcoin · Cash App Pay (USD)</p>
        </div>
      </section>

      <Section id="services"><Head eyebrow="Core offerings" title="Tailored storage & mineral solutions" />
        <div className="grid gap-6 md:grid-cols-3">{SERVICES.map(([t, d], i) => (
          <div key={t} className="card space-y-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-sm font-extrabold text-amber-400">0{i + 1}</div><h3 className="text-xl font-bold">{t}</h3><p className="muted text-sm">{d}</p></div>))}
        </div>
        <div className="mt-10"><OnboardingVideo /></div>
      </Section>

      <Section id="fees" alt><Head eyebrow="Transparent pricing" title="Fee schedule & custody calculator" sub="Baseline rates are published below. Institutional and bespoke mandates are quoted individually." />
        <p className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">Commercial terms are subject to written agreement and solicitor-approved contractual documents.</p>
        <FeeCalculator /></Section>

      <Section id="logistics"><Head eyebrow="Armoured logistics & redemption" title="Taking delivery, collecting or selling back" sub="Every release of metal needs verified instructions from an authorised signatory." />
        <div className="mb-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">{STEPS.map(([t, d], i) => <div key={t} className="card"><span className="mb-3 inline-block rounded-full bg-slate-900 px-3 py-1 text-xs font-bold text-amber-400">{i + 1}</span><h3 className="font-bold">{t}</h3><p className="muted mt-1.5 text-sm">{d}</p></div>)}</div>
        <div className="card overflow-x-auto !p-0"><table className="w-full text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-900/50"><tr><th className="th">Route</th><th className="th">Target timing after verified instruction</th><th className="th">Notes</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">{TURNAROUND.map((r) => <tr key={r[0]}><td className="td font-semibold">{r[0]}</td><td className="td">{r[1]}</td><td className="td muted">{r[2]}</td></tr>)}</tbody></table>
          <p className="muted border-t border-slate-200 px-5 py-3 text-xs dark:border-slate-700">Targets are subject to the custody and dispatch terms. Armoured carriers: {COMPLIANCE.carriers}</p></div></Section>

      <Section id="trust" alt><Head eyebrow="Verify us" title="Regulation, audit & insurance" sub="Each item should link to a public register or a document you can check independently." />
        <div className="grid gap-6 lg:grid-cols-2">
          <div id="legal" className="card space-y-2.5 text-sm"><h3 className="text-lg font-bold">Company &amp; registration</h3>
            {[['Registered company name', COMPLIANCE.companyName], ['Companies House number', COMPLIANCE.companyNumber], ['Registered office', COMPLIANCE.registeredOffice], ['VAT number', COMPLIANCE.vatNumber], ['ICO registration', COMPLIANCE.icoNumber]].map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-2"><span className="muted">{k}</span><span>{v}</span></div>)}
            <a className="text-xs font-semibold underline" href="https://find-and-update.company-information.service.gov.uk/" target="_blank" rel="noopener noreferrer">Check the Companies House register</a></div>
          <div className="card space-y-4 text-sm"><div><h3 className="text-lg font-bold">FCA status</h3>
            <p className="muted mt-1.5">Storing physical gold and other metals is generally not itself a regulated activity under the Financial Services and Markets Act, so physical bullion custody sits outside FCA authorisation. <strong>FCA protections and the Financial Services Compensation Scheme do not apply</strong> to metal held with us. This disclosure requires firm-specific UK solicitor sign-off before publication.</p></div>
            <div><h3 className="text-lg font-bold">Anti-money-laundering</h3><p className="muted mt-1.5">We verify client identity, beneficial owners and source of funds, screen against sanctions lists and keep records as the Money Laundering Regulations require. Supervisor: {COMPLIANCE.amlSupervisor}. MLRO: {COMPLIANCE.mlro}.</p></div></div>
        </div>
        <h3 className="mb-4 mt-10 text-xl font-bold">Audit, assay &amp; insurance partners</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[['Independent XRF assay', COMPLIANCE.xrfPartner], ['Third-party vault auditor', COMPLIANCE.auditor], ['Insurance broker', COMPLIANCE.insuranceBroker], ['Insurer / syndicate', COMPLIANCE.insurer]].map(([t, p]) => <div key={t} className="rounded-2xl border border-dashed border-slate-300 p-4 dark:border-slate-600"><p className="text-sm font-bold">{t}</p><p className="mt-2 text-sm">{p}</p><p className="muted mt-2 text-xs">Published only with written partner permission.</p></div>)}</div>
        <h3 className="mb-4 mt-10 text-xl font-bold">Our facilities</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{['London Mayfair vault', 'City of London vault', 'Birmingham facility', 'Weighing room', 'Assay room', 'Virtual walkthrough'].map((t) => <div key={t} className="flex aspect-video items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-100 text-sm text-slate-500 dark:border-slate-600 dark:bg-slate-800">{t}: verified photography pending</div>)}</div></Section>

      <Section id="testimonials"><Head eyebrow="Client trust" title="What clients say" />
        <p className="mb-6 text-xs text-slate-500">No testimonials are published until a named client has provided verifiable consent.</p></Section>

      <Section id="insights" alt><Head eyebrow="Market insights & guides" title="Know what you are buying" sub="Plain-English guides. General information only, not tax, legal or investment advice." />
        <div className="grid gap-5 md:grid-cols-2">{INSIGHTS.map(([t, b]) => <details key={t} className="card"><summary className="cursor-pointer font-bold">{t}</summary><p className="muted mt-3 text-sm leading-relaxed">{b}</p></details>)}</div></Section>

      <Section id="faq"><div className="mx-auto max-w-3xl"><Head eyebrow="FAQ" title="Common questions answered" />
        <div className="space-y-3">{FAQ.map(([q, a], i) => <div key={q} className="card !p-0 overflow-hidden"><button className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-semibold" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}><span>{q}</span><span className="text-lg font-bold">{open === i ? '−' : '+'}</span></button>{open === i && <p className="muted px-5 pb-4 text-sm">{a}</p>}</div>)}</div></div></Section>

      <Section id="contact" alt><div className="grid items-start gap-8 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5"><p className="eyebrow">Direct advisory</p><h2 className="h2 !text-3xl">Speak with our vault desk</h2>
          <p className="muted text-sm">Securing personal bullion, warehousing minerals or scaling a corporate reserve: our specialists can help.</p>
          <div className="card space-y-1.5 text-sm"><p><strong>Office:</strong> {COMPLIANCE.officeAddress}</p><p><strong>Email:</strong> {COMPLIANCE.contactEmail}</p><p><strong>Phone:</strong> {COMPLIANCE.contactPhone}</p></div></div>
        <div className="lg:col-span-7"><Contact /></div></div></Section>

      <footer className="bg-slate-900 py-10 text-sm text-slate-300">
        <div className="mx-auto max-w-7xl space-y-4 px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap justify-between gap-4"><Logo small /><div className="flex flex-wrap gap-4 text-xs"><a href="#fees">Fees</a><a href="#logistics">Logistics</a><Link to="/reserves">Proof of Reserves</Link><Link to="/status">System Status</Link><a href="#legal">Regulatory &amp; legal</a><a href="#faq">FAQ</a></div></div>
          <p className="border-t border-slate-800 pt-4 text-[11px] leading-relaxed text-slate-400">Physical bullion custody is not FCA-regulated and is not covered by the Financial Services Compensation Scheme. The value of metals can fall as well as rise. © {new Date().getFullYear()} StoreFront Vault.</p>
        </div>
      </footer>
    </div>
  );
}
