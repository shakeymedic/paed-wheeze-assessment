// Checks the doses the tool works out from weight and age, on the website (index.html) and on
// the SharePoint copy (paed-wheeze-standalone.html).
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

    test(`${file}: prednisolone 1 mg/kg rounded up to 5 mg, capped by age`, async () => {
        // 13 kg, age 3: 13 mg rounds up to 15 mg, under the 20 mg cap for 2 to 5 years.
        assert.match(await steroid(await child(file, { years: 3, kg: 13 }), 'Prednisolone'), /^15mg OD/);
        // 12 kg, age 1: 12 mg rounds to 15 mg, capped at 10 mg under 2 years.
        assert.match(await steroid(await child(file, { years: 1, kg: 12 }), 'Prednisolone'), /^10mg OD.*capped, max 10mg/);
        // 28 kg, age 4: capped at 20 mg.
        assert.match(await steroid(await child(file, { years: 4, kg: 28 }), 'Prednisolone'), /^20mg OD.*max 20mg/);
        // 40 kg, age 9: capped at 30 mg.
        assert.match(await steroid(await child(file, { years: 9, kg: 40 }), 'Prednisolone'), /^30mg OD.*max 30mg/);
        // 60 kg, age 14: capped at 40 mg.
        assert.match(await steroid(await child(file, { years: 14, kg: 60 }), 'Prednisolone'), /^40mg OD.*max 40mg/);
    });

    test(`${file}: prednisolone on maintenance steroids is 1 to 2 mg/kg, max 60 mg`, async () => {
        assert.match(await steroid(await child(file, { years: 8, kg: 22 }), 'Prednisolone', true), /^25–45mg/);
        assert.match(await steroid(await child(file, { years: 14, kg: 45 }), 'Prednisolone', true), /^45–60mg/);
    });

    test(`${file}: IV hydrocortisone 4 mg/kg, max 100 mg (BNFc)`, async () => {
        assert.match(await steroid(await child(file, { years: 3, kg: 14 }), 'Hydrocortisone'), /^56mg IV 6-hrly/);
        assert.match(await steroid(await child(file, { years: 12, kg: 40 }), 'Hydrocortisone'), /^100mg IV.*capped/);
    });

    test(`${file}: IV hydrocortisone by age when no weight: 25 mg under 1, 50 mg 2 to 4, 100 mg 5+`, async () => {
        assert.match(await steroid(await child(file, { years: 0.5 }), 'Hydrocortisone'), /^25mg/);
        assert.match(await steroid(await child(file, { years: 3 }), 'Hydrocortisone'), /^50mg/);
        assert.match(await steroid(await child(file, { years: 7 }), 'Hydrocortisone'), /^100mg/);
    });

    test(`${file}: IV hydrocortisone by age for a child aged 1 and a half (BNFc: 25 mg for "1 month to 1 year", i.e. up to the 2nd birthday)`, { todo: 'tool gives 50 mg from the first birthday; BNFc and the tool\'s own text give 25 mg until the second birthday' }, async () => {
        assert.match(await steroid(await child(file, { years: 1.5 }), 'Hydrocortisone'), /^25mg/);
    });

    test(`${file}: dexamethasone 0.15 mg/kg`, async () => {
        assert.match(await steroid(await child(file, { years: 4, kg: 16 }), 'Dexamethasone'), /^2\.40mg/);
    });

    test(`${file}: IV magnesium sulfate 40 mg/kg over 20 minutes, max 2 g (BNFc)`, async () => {
        assert.match(await val(await child(file, { years: 6, kg: 20 }), 'mgso4-dose'), /^800mg IV over 20 min/);
        const big = await child(file, { years: 14, kg: 60 });
        assert.match(await val(big, 'mgso4-dose'), /^2000mg IV.*capped at max 2g/);
    });

    test(`${file}: IV salbutamol bolus 5 micrograms/kg under 2, 15 micrograms/kg from 2, max 250 micrograms (BNFc)`, async () => {
        const bolus = async (years, kg) => {
            const p = await child(file, { years, kg });
            await set(p, 'input[name="secondline-agent"][value="IV Salbutamol bolus"]', true);
            return val(p, 'secondline-dose');
        };
        assert.match(await bolus(1, 10), /^50mcg IV bolus.*5mcg\/kg/);
        assert.match(await bolus(4, 16), /^240mcg IV bolus.*15mcg\/kg/);
        assert.match(await bolus(8, 25), /^250mcg IV bolus/);
    });

    test(`${file}: IV aminophylline 5 mg/kg load (max 500 mg), then 1 mg/kg/h under 12 or 0.5 to 0.7 mg/kg/h from 12 (BNFc)`, async () => {
        const amino = async (years, kg, onTheophylline = false) => {
            const p = await child(file, { years, kg });
            if (onTheophylline) await set(p, '#secondline-on-theophylline', true);
            await set(p, 'input[name="secondline-agent"][value="IV Aminophylline"]', true);
            return [await val(p, 'secondline-dose'), await val(p, 'secondline-infusion')];
        };
        let [load, inf] = await amino(6, 20);
        assert.match(load, /^100mg IV loading dose/);
        assert.match(inf, /^20\.0mg\/hr/);
        [load, inf] = await amino(15, 110);
        assert.match(load, /^500mg IV loading dose.*capped/);
        assert.match(inf, /^55\.0–77\.0mg\/hr/);
        [load] = await amino(10, 30, true);
        assert.match(load, /DO NOT GIVE loading dose/);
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
