// Checks the dose guidance the tool shows, on the website (index.html) and on the SharePoint copy
// (paed-wheeze-standalone.html). Since January 2027 the tool shows doses per kg or by the published
// age band only: it no longer works out a dose from the weight (MHRA software guidance v1.10g).
// Doses are those in the tool (Partners in Paediatrics 2025-28). Checked against BNFc on
// 23 Dec 2026: ipratropium, IV hydrocortisone by weight, IV magnesium sulfate, IV salbutamol
// bolus and IV aminophylline match BNFc. Prednisolone caps (10/20/30/40 mg by age) are the
// local guideline's and are lower than BNFc's (1 to 2 mg/kg, max 40 mg; 40 to 50 mg from 12).
// A test marked "todo" records a place where the tool does not match its own wording or
// BNFc: it is reported but does not fail the run until someone decides which is right.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { openPage, closeBrowser, set } from './helpers.mjs';

after(closeBrowser);

// Date of birth for a child of the given age in years (plus a few days, away from birthdays).
function dob(years) {
    const d = new Date(Date.now() - (years * 365.25 + 5) * 86400000);
    return d.toISOString().slice(0, 10);
}

async function child(file, { years, kg }) {
    const p = await openPage(file);
    if (years !== undefined) await set(p, '#pt-dob', dob(years));
    if (kg !== undefined) await set(p, '#pt-weight', kg);
    return p;
}
const val = (p, id) => p.inputValue('#' + id);
const steroid = async (p, drug, maintenance = false) => {
    if (maintenance) await set(p, '#steroid-maintenance', true);
    await set(p, '#steroid-drug', drug);
    return val(p, 'steroid-dose');
};

for (const file of ['index.html', 'paed-wheeze-standalone.html']) {
    test(`${file}: loads with no script errors`, async () => {
        const p = await openPage(file);
        assert.deepEqual(p.errors, []);
    });

    test(`${file}: nebulised salbutamol by age: under 5 2.5 mg, 5 to 11 2.5 to 5 mg, 12+ 5 mg (all within BNFc)`, async () => {
        for (const [years, want] of [[3, /^2\.5mg/], [5, /^2\.5–5mg/], [11.5, /^2\.5–5mg/], [12, /^5mg/]]) {
            const p = await child(file, { years });
            await set(p, 'input[name="salb-route"][value="Nebulised"]', true);
            assert.match(await val(p, 'salb-dose'), want, `age ${years}`);
        }
    });

    test(`${file}: ipratropium 250 micrograms under 12, 500 micrograms from 12 (BNFc)`, async () => {
        assert.match(await val(await child(file, { years: 11.5 }), 'ipra-dose'), /^250mcg/);
        assert.match(await val(await child(file, { years: 12 }), 'ipra-dose'), /^500mcg/);
    });

    test(`${file}: prednisolone shows 1 mg/kg with the age caps, not a dose for the weight`, async () => {
        const d = await steroid(await child(file, { years: 3, kg: 13 }), 'Prednisolone');
        assert.equal(d, '1mg/kg OD (round up to nearest 5mg): <2yr max 10mg, 2-5yr max 20mg, >5yr max 30mg, ≥12yr max 40mg');
        assert.match(await steroid(await child(file, { years: 8, kg: 22 }), 'Prednisolone', true), /^1-2mg\/kg \(max 60mg\)/);
    });

    test(`${file}: IV hydrocortisone shows the BNFc age band and 4 mg/kg, never a dose for the weight`, async () => {
        assert.match(await steroid(await child(file, { years: 3, kg: 14 }), 'Hydrocortisone'), /^50mg IV 6-hrly \(BNFc age band\), or 4mg\/kg/);
        assert.match(await steroid(await child(file, { years: 1.5 }), 'Hydrocortisone'), /^25mg/);
        assert.match(await steroid(await child(file, { years: 7 }), 'Hydrocortisone'), /^100mg/);
        assert.ok(!/56mg/.test(await steroid(await child(file, { years: 3, kg: 14 }), 'Hydrocortisone')));
    });

    test(`${file}: dexamethasone and magnesium sulfate per kg only`, async () => {
        assert.match(await steroid(await child(file, { years: 4, kg: 16 }), 'Dexamethasone'), /^0\.15mg\/kg/);
        assert.match(await val(await child(file, { years: 6, kg: 20 }), 'mgso4-dose'), /^40mg\/kg IV over 20 min \(max 2g\)/);
    });

    test(`${file}: IV salbutamol bolus and aminophylline per kg only`, async () => {
        let p = await child(file, { years: 4, kg: 16 });
        await set(p, 'input[name="secondline-agent"][value="IV Salbutamol bolus"]', true);
        assert.match(await val(p, 'secondline-dose'), /^<2yr 5mcg\/kg \(max 250mcg\) \| ≥2yr 15mcg\/kg/);
        p = await child(file, { years: 6, kg: 20 });
        await set(p, 'input[name="secondline-agent"][value="IV Aminophylline"]', true);
        assert.match(await val(p, 'secondline-dose'), /^5mg\/kg IV loading dose \(max 500mg\)/);
        assert.match(await val(p, 'secondline-infusion'), /^1mo-11yr: 1mg\/kg\/hr/);
        p = await child(file, { years: 10, kg: 30 });
        await set(p, '#secondline-on-theophylline', true);
        await set(p, 'input[name="secondline-agent"][value="IV Aminophylline"]', true);
        assert.match(await val(p, 'secondline-dose'), /DO NOT GIVE loading dose/);
    });

    test(`${file}: the weight is kept for the note`, async () => {
        const p = await child(file, { years: 4, kg: 16 });
        assert.equal(await p.inputValue('#pt-weight'), '16');
    });

    test(`${file}: severity shows the worst feature ticked`, async () => {
        const p = await openPage(file);
        const banner = () => p.$eval('#severity-banner-text', (el) => el.textContent.trim());
        assert.equal(await banner(), 'NOT YET ASSESSED');
        const levels = await p.$$eval('.sev-cb', (els) => els.map((e) => e.dataset.level));
        await set(p, `.sev-cb[data-level="mildmod"]`, true);
        assert.equal(await banner(), 'MILD / MODERATE');
        await set(p, `.sev-cb[data-level="lifethreat"]`, true);
        assert.equal(await banner(), 'LIFE-THREATENING');
        await set(p, `.sev-cb[data-level="severe"]`, true);
        assert.equal(await banner(), 'LIFE-THREATENING');
        assert.ok(levels.includes('severe'));
    });
}
