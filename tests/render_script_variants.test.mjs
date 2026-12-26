import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";
import test from "node:test";
import {chromium} from "playwright";


const css = readFileSync(new URL("../src/styling.css", import.meta.url), "utf8");
const frontTemplate = readFileSync(new URL("../src/front.html", import.meta.url), "utf8");
const backTemplate = readFileSync(new URL("../src/back.html", import.meta.url), "utf8");
const frontScriptStart = frontTemplate.indexOf("<script>");
const frontScriptEnd = frontTemplate.indexOf("</script>", frontScriptStart);
const frontScriptSource = frontTemplate.slice(frontScriptStart + "<script>".length, frontScriptEnd);
const openCCPath = fileURLToPath(
    new URL("../vendor/opencc-js-1.4.2/_lapis_opencc.js", import.meta.url),
);
const openCCSource = readFileSync(openCCPath, "utf8");
const instrumentedOpenCCSource = `
globalThis.__openCCBundleEvaluations = (globalThis.__openCCBundleEvaluations || 0) + 1;
${openCCSource}
{
    const originalConverter = globalThis.OpenCC.Converter;
    globalThis.OpenCC.Converter = function (...args) {
        globalThis.__openCCConverterConstructions =
            (globalThis.__openCCConverterConstructions || 0) + 1;
        return Reflect.apply(originalConverter, this, args);
    };
}
`;

function markedSource(startMarker, endMarker) {
    const start = backTemplate.indexOf(startMarker);
    const end = backTemplate.indexOf(endMarker);
    assert.notEqual(start, -1, `${startMarker} is missing`);
    assert.notEqual(end, -1, `${endMarker} is missing`);
    return backTemplate.slice(start + startMarker.length, end);
}

const variantSource = markedSource("// <script-variants>", "// </script-variants>");
const toneSource = markedSource("// <tone-coloring>", "// </tone-coloring>");


async function setPersistentPageContent(page) {
    await page.setContent(`
        <base href="https://lapis.test/">
        <style>${css}</style>
        <div class="card"><div id="qa"></div></div>
    `);
}


async function renderPersistentVariantCard(page, expression) {
    await page.evaluate(({expression, source}) => {
        const qa = document.getElementById("qa");
        const lapis = document.createElement("div");
        lapis.id = "lapis";
        lapis.lang = "zh-Hans";

        const vocab = document.createElement("div");
        vocab.className = "vocab";
        vocab.textContent = expression;

        const variants = document.createElement("div");
        variants.className = "script-variants";
        variants.hidden = true;

        lapis.append(vocab, variants);
        qa.replaceChildren(lapis);
        (globalThis.__variantRoots ||= []).push(lapis);
        eval(`${source}\nrenderExpressionVariantsWhenReady(lapis);`);
    }, {expression, source: variantSource});
}


async function renderCard(page, {
    expression,
    reading,
    nightMode = false,
    mobile = false,
    loadOpenCC = true,
}) {
    const mode = nightMode ? "card nightMode" : "card";
    const htmlClass = mobile ? "mobile" : "";
    await page.setContent(`
        <style>${css}</style>
        <div class="${mode}">
            <div id="lapis" lang="zh-Hans">
                <div class="vocab">${expression}</div>
                <div class="script-variants" aria-label="Chinese character variants" hidden></div>
                <div class="reading">${reading}</div>
                <div class="sentence">这是<b>${expression}</b>。</div>
                <div class="sentence-alt">这是<b>${expression}</b>。</div>
            </div>
        </div>
    `);
    await page.evaluate(value => document.documentElement.className = value, htmlClass);
    if (loadOpenCC) {
        await page.addScriptTag({path: openCCPath});
    } else {
        await page.evaluate(() => globalThis.OpenCC = undefined);
    }

    const applied = await page.evaluate(
        source => eval(`${source.variants}\n${source.tones}\n({
            variantApplied: renderExpressionVariants(
                document.getElementById("lapis"),
                source.loadOpenCC ? globalThis.OpenCC : {},
            ),
            toneApplied: applyToneColors(),
        });`),
        {variants: variantSource, tones: toneSource, loadOpenCC},
    );
    return page.evaluate(appliedResult => {
        const container = document.querySelector(".script-variants");
        const firstVariant = document.querySelector(".script-variant");
        const firstLabel = document.querySelector(".script-variant-label");
        const firstVariantText = document.querySelector(".script-variant-text");
        const vocab = document.querySelector(".vocab");
        const labelBox = firstLabel?.getBoundingClientRect();
        const variantTextBox = firstVariantText?.getBoundingClientRect();
        const labelFontSize = firstLabel
            ? Number.parseFloat(getComputedStyle(firstLabel).fontSize)
            : null;
        return {
            ...appliedResult,
            lapisLanguage: document.getElementById("lapis")?.lang,
            primaryLanguage: vocab?.lang,
            primaryFont: getComputedStyle(vocab).fontFamily,
            containerHidden: container?.hidden,
            labels: Array.from(document.querySelectorAll(".script-variant-label"))
                .map(element => element.textContent),
            variants: Array.from(document.querySelectorAll(".script-variant-text"))
                .map(element => element.textContent),
            variantLanguages: Array.from(document.querySelectorAll(".script-variant"))
                .map(element => element.lang),
            variantFont: firstVariant ? getComputedStyle(firstVariant).fontFamily : null,
            variantSize: container ? getComputedStyle(container).fontSize : null,
            variantColor: container ? getComputedStyle(container).color : null,
            variantOpticalOffsetRatio: labelBox && variantTextBox && labelFontSize
                ? (
                    (labelBox.top + labelBox.height / 2) -
                    (variantTextBox.top + variantTextBox.height / 2)
                ) / labelFontSize
                : null,
            primaryToneSpans: document.querySelectorAll(".vocab [class^='tone-']").length,
            variantToneSpans: document.querySelectorAll(".script-variants [class^='tone-']").length,
        };
    }, applied);
}


async function launchBrowser() {
    let lastError;
    const candidates = [
        ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
            ? [{headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}]
            : []),
        {headless: true},
        {channel: "chrome", headless: true},
        {channel: "msedge", headless: true},
    ];
    for (const options of candidates) {
        try {
            return await chromium.launch(options);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError;
}


test("renders labeled variants, language-aware fonts, and graceful fallback", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();

        const simplified = await renderCard(page, {
            expression: "中国",
            reading: "zhōng guó",
        });
        assert.equal(simplified.variantApplied, true);
        assert.equal(simplified.toneApplied, true);
        assert.equal(simplified.lapisLanguage, "zh-Hans");
        assert.equal(simplified.primaryLanguage, "zh-Hans");
        assert.equal(simplified.containerHidden, false);
        assert.deepEqual(simplified.labels, ["繁"]);
        assert.deepEqual(simplified.variants, ["中國"]);
        assert.deepEqual(simplified.variantLanguages, ["zh-Hant"]);
        assert.match(simplified.variantFont, /Noto Serif CJK TC/);
        assert.equal(simplified.variantSize, "22px");
        assert.equal(simplified.variantColor, "rgba(0, 0, 0, 0.6)");
        assert.ok(Math.abs(simplified.variantOpticalOffsetRatio - 0.1) < 0.02);
        assert.equal(simplified.primaryToneSpans, 2);
        assert.equal(simplified.variantToneSpans, 0);

        const traditional = await renderCard(page, {
            expression: "中國",
            reading: "ㄓㄨㄥㄍㄨㄛˊ",
            nightMode: true,
            mobile: true,
        });
        assert.equal(traditional.variantApplied, true);
        assert.equal(traditional.lapisLanguage, "zh-Hant");
        assert.equal(traditional.primaryLanguage, "zh-Hant");
        assert.deepEqual(traditional.labels, ["简"]);
        assert.deepEqual(traditional.variants, ["中国"]);
        assert.deepEqual(traditional.variantLanguages, ["zh-Hans"]);
        assert.match(traditional.primaryFont, /Noto Serif CJK TC/);
        assert.equal(traditional.variantSize, "16px");
        assert.equal(traditional.variantColor, "rgba(255, 255, 255, 0.58)");
        assert.ok(Math.abs(traditional.variantOpticalOffsetRatio - 0.1) < 0.02);
        assert.equal(traditional.primaryToneSpans, 2);
        assert.equal(traditional.variantToneSpans, 0);

        const unavailable = await renderCard(page, {
            expression: "中国",
            reading: "zhōng guó",
            loadOpenCC: false,
        });
        assert.equal(unavailable.variantApplied, false);
        assert.equal(unavailable.toneApplied, true);
        assert.equal(unavailable.containerHidden, true);
        assert.deepEqual(unavailable.variants, []);
        assert.equal(unavailable.primaryToneSpans, 2);
    } finally {
        await browser.close();
    }
});


test("loads OpenCC and constructs converters once across persistent card renders", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        let scriptRequests = 0;
        await page.route("https://lapis.test/_lapis_opencc.js", async route => {
            scriptRequests += 1;
            await new Promise(resolve => setTimeout(resolve, 100));
            await route.fulfill({
                body: instrumentedOpenCCSource,
                contentType: "text/javascript; charset=utf-8",
            });
        });
        await setPersistentPageContent(page);

        await renderPersistentVariantCard(page, "中国");
        await renderPersistentVariantCard(page, "软件");
        await page.waitForFunction(() => (
            document.querySelector(".script-variant-text")?.textContent === "軟件"
        ));

        await renderPersistentVariantCard(page, "中國");
        await page.waitForFunction(() => (
            document.querySelector(".script-variant-text")?.textContent === "中国"
        ));

        const result = await page.evaluate(() => ({
            bundleEvaluations: globalThis.__openCCBundleEvaluations,
            converterConstructions: globalThis.__openCCConverterConstructions,
            detachedFirstRootWasUntouched:
                globalThis.__variantRoots[0].querySelectorAll(".script-variant").length === 0,
            currentVariant: document.querySelector(".script-variant-text")?.textContent,
        }));
        assert.equal(scriptRequests, 1);
        assert.equal(result.bundleEvaluations, 1);
        assert.equal(result.converterConstructions, 2);
        assert.equal(result.detachedFirstRootWasUntouched, true);
        assert.equal(result.currentVariant, "中国");
    } finally {
        await browser.close();
    }
});


test("retries OpenCC after a load failure and leaves the failed card usable", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        const warnings = [];
        page.on("console", message => {
            if (message.type() === "warning") warnings.push(message.text());
        });
        let scriptRequests = 0;
        await page.route("https://lapis.test/_lapis_opencc.js", async route => {
            scriptRequests += 1;
            if (scriptRequests === 1) {
                await route.abort("failed");
                return;
            }
            await route.fulfill({
                body: instrumentedOpenCCSource,
                contentType: "text/javascript; charset=utf-8",
            });
        });
        await setPersistentPageContent(page);

        await renderPersistentVariantCard(page, "中国");
        await page.waitForFunction(() => (
            globalThis.__lapisChineseState?.openCCPromise === null
        ));
        const failedCard = await page.evaluate(() => ({
            hidden: document.querySelector(".script-variants")?.hidden,
            variantCount: document.querySelectorAll(".script-variant").length,
        }));
        assert.equal(failedCard.hidden, true);
        assert.equal(failedCard.variantCount, 0);

        await renderPersistentVariantCard(page, "中国");
        await page.waitForFunction(() => (
            document.querySelector(".script-variant-text")?.textContent === "中國"
        ));
        assert.equal(scriptRequests, 2);
        assert.equal(await page.evaluate(() => globalThis.__openCCBundleEvaluations), 1);
        assert.equal(await page.evaluate(() => globalThis.__openCCConverterConstructions), 2);
        assert.equal(
            warnings.filter(message => message.includes("could not load character conversion data")).length,
            1,
        );
    } finally {
        await browser.close();
    }
});


test("preloads and warms OpenCC on the front so the back renders variants synchronously", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        let scriptRequests = 0;
        await page.route("https://lapis.test/_lapis_opencc.js", async route => {
            scriptRequests += 1;
            await route.fulfill({
                body: instrumentedOpenCCSource,
                contentType: "text/javascript; charset=utf-8",
            });
        });
        await setPersistentPageContent(page);

        await page.evaluate(source => {
            const qa = document.getElementById("qa");
            qa.innerHTML = '<div id="lapis"><main><div class="front-vocab">中国</div></main></div>';
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
        }, frontScriptSource);

        await page.waitForFunction(() => Boolean(globalThis.__lapisChineseState?.openCCConverters));

        const syncVariant = await page.evaluate(source => {
            const qa = document.getElementById("qa");
            qa.innerHTML = `
                <div id="lapis" lang="zh-Hans">
                    <div class="vocab">中国</div>
                    <div class="script-variants" hidden></div>
                </div>
            `;
            const lapis = document.getElementById("lapis");
            eval(`${source}\nrenderExpressionVariantsWhenReady(lapis);`);
            return {
                variantText: document.querySelector(".script-variant-text")?.textContent,
                containerHidden: document.querySelector(".script-variants")?.hidden,
                bundleEvaluations: globalThis.__openCCBundleEvaluations,
                converterConstructions: globalThis.__openCCConverterConstructions,
            };
        }, variantSource);

        assert.equal(scriptRequests, 1);
        assert.equal(syncVariant.variantText, "中國");
        assert.equal(syncVariant.containerHidden, false);
        assert.equal(syncVariant.bundleEvaluations, 1);
        assert.equal(syncVariant.converterConstructions, 2);
    } finally {
        await browser.close();
    }
});


test("a new front joins an in-flight OpenCC request and detects its own script", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        await setPersistentPageContent(page);
        await page.evaluate(source => {
            globalThis.__lapisChineseState = {
                openCCPromise: new Promise(resolve => { globalThis.finishLoading = resolve; }),
            };
            const qa = document.getElementById("qa");
            qa.innerHTML = '<div id="lapis" lang="zh-Hans"><div class="front-vocab">臺灣</div></div>';
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
            globalThis.finishLoading({Converter: ({to}) => () => to === "tw" ? "臺灣" : "台湾"});
        }, frontScriptSource);
        await page.waitForFunction(() => document.getElementById("lapis").lang === "zh-Hant", null, {timeout: 3000});
    } finally {
        await browser.close();
    }
});

test("a cold back colors the other script with variant rows hidden and language forced", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        await page.route("https://lapis.test/_lapis_opencc.js", route => route.fulfill({
            body: openCCSource, contentType: "text/javascript; charset=utf-8",
        }));
        await setPersistentPageContent(page);
        await page.addStyleTag({content: ':root { --script-variants: "off"; --default-script: "zh-Hans"; }'});
        await page.evaluate(source => {
            const qa = document.getElementById("qa");
            qa.innerHTML = `<div id="lapis">
                <div class="vocab">一会儿</div><div class="script-variants" hidden></div>
                <div class="reading">yī huì r5</div><div class="sentence"><strong>一會兒</strong></div>
            </div>`;
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
        }, backTemplate.split("<script>")[1].split("</script>")[0]);
        await page.waitForSelector(".sentence .tone-5", {timeout: 5000});
        assert.equal(await page.locator(".script-variants").isHidden(), true);
        assert.equal(await page.locator("#lapis").getAttribute("lang"), "zh-Hans");
        for (const selector of [".vocab", ".reading", ".sentence strong"]) {
            assert.deepEqual(await page.locator(selector + " span").evaluateAll(nodes => nodes.map(n => n.className)),
                ["tone-1", "tone-4", "tone-5"]);
        }
    } finally {
        await browser.close();
    }
});

test("updates header maxHeight after asynchronous variant rendering", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        await page.route("https://lapis.test/_lapis_opencc.js", async route => {
            await new Promise(resolve => setTimeout(resolve, 60));
            await route.fulfill({
                body: instrumentedOpenCCSource,
                contentType: "text/javascript; charset=utf-8",
            });
        });
        await setPersistentPageContent(page);

        const backScriptStart = backTemplate.indexOf("<script>");
        const backScriptEnd = backTemplate.indexOf("</script>", backScriptStart);
        const backScriptSource = backTemplate.slice(backScriptStart + "<script>".length, backScriptEnd);

        const initialHeight = await page.evaluate(source => {
            const qa = document.getElementById("qa");
            const svgDataUrl = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%3C/svg%3E";
            qa.innerHTML = `
                <div id="lapis" lang="zh-Hans">
                    <main>
                        <div class="def-header">
                            <div class="dh-vocab">
                                <div class="vocab">中国</div>
                                <div class="script-variants" hidden></div>
                                <div class="info"><div class="reading">zhōng guó</div><div class="audio-buttons"></div></div>
                            </div>
                            <div class="dh-image"><div class="image tappable"><img src="${svgDataUrl}"></div></div>
                        </div>
                        <div class="sentence">我住在<b>中国</b>。<div class="audio-buttons-alt"></div></div>
                        <div class="def-info"></div>
                        <div class="main-def"><div class="definition"></div></div>
                        <div class="sentence-alt"><div class="audio-buttons-alt"></div></div>
                        <div class="modal-bg"><div class="img-popup"></div></div>
                    </main>
                </div>
                <div id="audio-button-source" hidden></div>
            `;
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
            return Number.parseFloat(document.querySelector(".def-header").style.maxHeight);
        }, backScriptSource);

        await page.waitForFunction(() => (
            document.querySelector(".script-variant-text")?.textContent === "中國"
        ));

        const updated = await page.evaluate(() => ({
            maxHeight: Number.parseFloat(document.querySelector(".def-header").style.maxHeight),
            vocabHeight: document.querySelector(".dh-vocab").offsetHeight,
        }));
        assert.ok(updated.maxHeight > initialHeight, `Expected maxHeight (${updated.maxHeight}) > initial (${initialHeight})`);
        assert.equal(updated.maxHeight, updated.vocabHeight);
    } finally {
        await browser.close();
    }
});


test("auto-detects Traditional script on card front, applies Traditional sans font, and honors user toggles", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        await page.route("https://lapis.test/_lapis_opencc.js", async route => {
            await route.fulfill({
                body: instrumentedOpenCCSource,
                contentType: "text/javascript; charset=utf-8",
            });
        });
        await setPersistentPageContent(page);

        // Front card auto-detects Traditional script once OpenCC loads.
        await page.evaluate(source => {
            const qa = document.getElementById("qa");
            qa.innerHTML = '<div id="lapis" lang="zh-Hans"><main><div class="front-vocab">臺灣</div></main></div>';
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
        }, frontScriptSource);

        await page.waitForFunction(() => document.getElementById("lapis")?.lang === "zh-Hant");
        const frontFont = await page.evaluate(() => getComputedStyle(document.querySelector(".front-vocab")).fontFamily);
        assert.match(frontFont, /Noto Serif CJK TC/);

        // Back card with Traditional expression uses Traditional sans-serif for .main-def
        // and colors cross-script <strong> in sentence.
        const backScriptStart = backTemplate.indexOf("<script>");
        const backScriptEnd = backTemplate.indexOf("</script>", backScriptStart);
        const backScriptSource = backTemplate.slice(backScriptStart + "<script>".length, backScriptEnd);

        const backCheck = await page.evaluate(source => {
            const qa = document.getElementById("qa");
            qa.innerHTML = `
                <div id="lapis" lang="zh-Hans">
                    <main>
                        <div class="def-header">
                            <div class="dh-vocab">
                                <div class="vocab">臺灣</div>
                                <div class="script-variants" hidden></div>
                                <div class="info"><div class="reading">tái wān</div><div class="audio-buttons"></div></div>
                            </div>
                        </div>
                        <div class="sentence">我住在<strong>台湾</strong>。<div class="audio-buttons-alt"></div></div>
                        <div class="def-info"></div>
                        <div class="main-def"><div class="definition"><div id="primary">Taiwan</div></div></div>
                        <div class="sentence-alt"><div class="audio-buttons-alt"></div></div>
                        <div class="modal-bg"><div class="img-popup"></div></div>
                    </main>
                </div>
                <div id="audio-button-source" hidden></div>
            `;
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
            return {
                lapisLang: document.getElementById("lapis").lang,
                defFont: getComputedStyle(document.querySelector(".main-def")).fontFamily,
                sentenceStrongToneClasses: Array.from(
                    document.querySelectorAll(".sentence strong [class^='tone-']"),
                    el => el.className,
                ),
            };
        }, backScriptSource);

        assert.equal(backCheck.lapisLang, "zh-Hant");
        assert.match(backCheck.defFont, /Noto Sans CJK TC/);
        assert.deepEqual(backCheck.sentenceStrongToneClasses, ["tone-2", "tone-1"]);

        // Verify --tone-coloring: "off" and --script-variants: "off" toggles.
        await page.addStyleTag({content: ':root { --tone-coloring: "off"; --script-variants: "off"; --default-script: "zh-Hant"; }'});
        const toggledOff = await page.evaluate(source => {
            const qa = document.getElementById("qa");
            qa.innerHTML = `
                <div id="lapis" lang="zh-Hans">
                    <main>
                        <div class="def-header">
                            <div class="dh-vocab">
                                <div class="vocab">中国</div>
                                <div class="script-variants" hidden></div>
                                <div class="info"><div class="reading">zhōng guó</div><div class="audio-buttons"></div></div>
                            </div>
                        </div>
                        <div class="sentence">我住在<b>中国</b>。<div class="audio-buttons-alt"></div></div>
                        <div class="def-info"></div>
                        <div class="main-def"><div class="definition"><div id="primary">China</div></div></div>
                        <div class="sentence-alt"><div class="audio-buttons-alt"></div></div>
                        <div class="modal-bg"><div class="img-popup"></div></div>
                    </main>
                </div>
                <div id="audio-button-source" hidden></div>
            `;
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
            return {
                lapisLang: document.getElementById("lapis").lang,
                variantHidden: document.querySelector(".script-variants").hidden,
                toneSpans: document.querySelectorAll("[class^='tone-']").length,
            };
        }, backScriptSource);

        assert.equal(toggledOff.lapisLang, "zh-Hant");
        assert.equal(toggledOff.variantHidden, true);
        assert.equal(toggledOff.toneSpans, 0);
    } finally {
        await browser.close();
    }
});


test("applies selectable Catppuccin themes on front and back cards", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        const backScriptStart = backTemplate.indexOf("<script>");
        const backScriptEnd = backTemplate.indexOf("</script>", backScriptStart);
        const backScriptSource = backTemplate.slice(backScriptStart + "<script>".length, backScriptEnd);

        async function inspectTheme(themeValue, nightMode) {
            await page.setContent(`
                <style>
                    ${css}
                    :root { --theme: "${themeValue}"; }
                </style>
                <div class="card${nightMode ? " nightMode" : ""}"><div id="qa"></div></div>
            `);

            // First render front card to confirm front sets documentElement.dataset.theme.
            const frontTheme = await page.evaluate(source => {
                const qa = document.getElementById("qa");
                qa.innerHTML = '<div id="lapis" lang="zh-Hans"><main><div class="front-vocab">中国</div></main></div>';
                const script = document.createElement("script");
                script.textContent = source;
                qa.appendChild(script);
                return {
                    htmlTheme: document.documentElement.dataset.theme,
                    cardBg: getComputedStyle(document.querySelector(".card")).backgroundColor,
                };
            }, frontScriptSource);

            // Then render back card and inspect card bg, elevated bg, fg, and tone-1 color.
            const backTheme = await page.evaluate(source => {
                const qa = document.getElementById("qa");
                qa.innerHTML = `
                    <div id="lapis" lang="zh-Hans">
                        <main>
                            <div class="def-header">
                                <div class="dh-vocab">
                                    <div class="vocab">中国</div>
                                    <div class="script-variants" hidden></div>
                                    <div class="info"><div class="reading">zhōng guó</div><div class="audio-buttons"></div></div>
                                </div>
                            </div>
                            <div class="sentence">我住在<b>中国</b>。<div class="audio-buttons-alt"></div></div>
                            <div class="def-info"></div>
                            <div class="main-def"><div class="definition"><div id="primary">China</div></div></div>
                            <div class="sentence-alt"><div class="audio-buttons-alt"></div></div>
                            <div class="modal-bg"><div class="img-popup"></div></div>
                        </main>
                    </div>
                    <div id="audio-button-source" hidden></div>
                `;
                globalThis.__lapisChineseState = {openCC: {Converter: () => value => value}};
                const script = document.createElement("script");
                script.textContent = source;
                qa.appendChild(script);
                return {
                    htmlTheme: document.documentElement.dataset.theme,
                    cardBg: getComputedStyle(document.querySelector(".card")).backgroundColor,
                    elevatedBg: getComputedStyle(document.querySelector(".dh-vocab")).backgroundColor,
                    tone1: getComputedStyle(document.querySelector(".vocab .tone-1")).color,
                    defBorder: getComputedStyle(document.querySelector(".main-def")).borderLeftColor,
                };
            }, backScriptSource);

            return {frontTheme, backTheme};
        }

        // Adaptive "catppuccin": Latte in light mode, Mocha in night mode.
        const autoLight = await inspectTheme("catppuccin", false);
        assert.equal(autoLight.frontTheme.cardBg, "rgb(239, 241, 245)");
        assert.equal(autoLight.backTheme.cardBg, "rgb(239, 241, 245)");
        assert.equal(autoLight.backTheme.elevatedBg, "rgb(230, 233, 239)");
        assert.equal(autoLight.backTheme.tone1, "rgb(210, 15, 57)");
        assert.equal(autoLight.backTheme.defBorder, "rgb(114, 135, 253)");

        const autoDark = await inspectTheme("catppuccin", true);
        assert.equal(autoDark.frontTheme.cardBg, "rgb(30, 30, 46)");
        assert.equal(autoDark.backTheme.cardBg, "rgb(30, 30, 46)");
        assert.equal(autoDark.backTheme.elevatedBg, "rgb(24, 24, 37)");
        assert.equal(autoDark.backTheme.tone1, "rgb(243, 139, 168)");
        assert.equal(autoDark.backTheme.defBorder, "rgb(180, 190, 254)");

        // Explicit Frappé (with accented spelling) works even in light mode.
        const frappe = await inspectTheme("catppuccin-frappé", false);
        assert.equal(frappe.frontTheme.htmlTheme, "catppuccin-frappe");
        assert.equal(frappe.backTheme.cardBg, "rgb(48, 52, 70)");
        assert.equal(frappe.backTheme.tone1, "rgb(231, 130, 132)");

        // Explicit Macchiato works in both light and night modes.
        const macchiato = await inspectTheme("catppuccin-macchiato", false);
        assert.equal(macchiato.backTheme.cardBg, "rgb(36, 39, 58)");
        assert.equal(macchiato.backTheme.tone1, "rgb(237, 135, 150)");

        // Explicit Latte works even when Anki nightMode is on.
        const latteInDark = await inspectTheme("catppuccin-latte", true);
        assert.equal(latteInDark.backTheme.cardBg, "rgb(239, 241, 245)");
        assert.equal(latteInDark.backTheme.tone1, "rgb(210, 15, 57)");
    } finally {
        await browser.close();
    }
});
