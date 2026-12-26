import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {chromium} from "playwright";


const frontTemplate = readFileSync(new URL("../src/front.html", import.meta.url), "utf8");
const backTemplate = readFileSync(new URL("../src/back.html", import.meta.url), "utf8");

function inlineScript(template) {
    const start = template.indexOf("<script>");
    const end = template.indexOf("</script>", start);
    assert.notEqual(start, -1, "inline script start is missing");
    assert.notEqual(end, -1, "inline script end is missing");
    return template.slice(start + "<script>".length, end);
}

const frontSource = inlineScript(frontTemplate);
const backSource = inlineScript(backTemplate);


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


async function renderClickCard(page, expression, sentenceHtml) {
    await page.evaluate(({expression, sentenceHtml, source}) => {
        const qa = document.getElementById("qa");
        const lapis = document.createElement("div");
        lapis.id = "lapis";

        const click = document.createElement("div");
        click.id = "click";
        const expressionElement = document.createElement("div");
        expressionElement.className = "front-vocab";
        expressionElement.textContent = expression;
        click.appendChild(expressionElement);

        const sentenceTemplate = document.createElement("template");
        sentenceTemplate.id = "click-sentence-template";
        const sentenceElement = document.createElement("div");
        sentenceElement.className = "front-sentence";
        sentenceElement.innerHTML = sentenceHtml;
        sentenceTemplate.content.appendChild(sentenceElement);

        lapis.append(click, sentenceTemplate);
        (globalThis.__frontRoots ||= []).push(lapis);
        qa.replaceChildren(lapis);

        const script = document.createElement("script");
        script.textContent = source;
        qa.appendChild(script);
    }, {expression, sentenceHtml, source: frontSource});
}


async function renderPlainFront(page, expression) {
    await page.evaluate(({expression, source}) => {
        const qa = document.getElementById("qa");
        const lapis = document.createElement("div");
        lapis.id = "lapis";
        const value = document.createElement("div");
        value.className = "front-vocab";
        value.textContent = expression;
        lapis.appendChild(value);
        qa.replaceChildren(lapis);

        const script = document.createElement("script");
        script.textContent = source;
        qa.appendChild(script);
    }, {expression, source: frontSource});
}


async function renderMinimalBack(page, audioText, tagText) {
    await page.evaluate(({audioText, tagText, source}) => {
        const qa = document.getElementById("qa");
        const lapis = document.createElement("div");
        lapis.id = "lapis";

        for (let index = 0; index < 3; index += 1) {
            const audio = document.createElement("div");
            audio.className = index === 0 ? "audio-buttons" : "audio-buttons-alt";
            lapis.appendChild(audio);
        }

        const tagsContainer = document.createElement("div");
        tagsContainer.className = "tags-container";
        const tagsSource = document.createElement("div");
        tagsSource.className = "tags";
        tagsSource.textContent = tagText;
        tagsContainer.appendChild(tagsSource);
        lapis.appendChild(tagsContainer);

        const defInfo = document.createElement("div");
        defInfo.className = "def-info";
        const mainDefinition = document.createElement("div");
        mainDefinition.className = "main-def";
        const definition = document.createElement("div");
        definition.className = "definition";
        mainDefinition.appendChild(definition);
        const modal = document.createElement("div");
        modal.className = "modal-bg";
        const popup = document.createElement("div");
        popup.className = "img-popup";
        modal.appendChild(popup);
        lapis.append(defInfo, mainDefinition, modal);

        const audioSource = document.createElement("div");
        audioSource.id = "audio-button-source";
        audioSource.hidden = true;
        const button = document.createElement("button");
        button.textContent = audioText;
        audioSource.appendChild(button);
        qa.replaceChildren(lapis, audioSource);

        const state = globalThis.__lapisChineseState;
        state.openCC = {Converter: () => value => value};

        const script = document.createElement("script");
        script.textContent = source;
        qa.appendChild(script);
    }, {audioText, tagText, source: backSource});
}


test("keeps Click-card content literal and replaces the persistent key listener", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        const pageErrors = [];
        page.on("pageerror", error => pageErrors.push(error.message));
        await page.setContent('<div id="qa"></div>');

        const adversarialSentence = '甲`乙 ${literal} "quote" <em>保留</em>';
        await renderClickCard(page, "第一", adversarialSentence);
        await page.click("#click");
        assert.equal(
            await page.locator("#click").innerText(),
            '甲`乙 ${literal} "quote" 保留',
        );
        assert.equal(await page.locator("#click em").innerText(), "保留");
        await page.click("#click");
        assert.equal(await page.locator("#click").innerText(), "第一");
        await page.keyboard.press("c");

        await renderClickCard(page, "第二", "当前句子");
        await page.keyboard.press("Shift+C");
        assert.equal(await page.locator("#click").innerText(), "当前句子");
        assert.equal(
            await page.evaluate(() => globalThis.__frontRoots[0].querySelector("#click").innerText),
            '甲`乙 ${literal} "quote" 保留',
        );

        await page.keyboard.press("Control+C");
        assert.equal(await page.locator("#click").innerText(), "当前句子");

        await renderPlainFront(page, "普通卡片");
        await page.keyboard.press("c");
        assert.equal(await page.locator(".front-vocab").innerText(), "普通卡片");
        assert.equal(
            await page.evaluate(() => globalThis.__lapisChineseState.clickKeyHandler),
            null,
        );

        await renderClickCard(page, "第三", "背面前的句子");
        await page.keyboard.press("c");
        const detachedRootIndex = await page.evaluate(() => globalThis.__frontRoots.length - 1);
        await renderMinimalBack(
            page,
            'sound` ${literal} "quote"',
            'tag`one tag${literal} tag"three',
        );
        await page.keyboard.press("c");
        const backResult = await page.evaluate(index => ({
            detachedText: globalThis.__frontRoots[index].querySelector("#click").innerText,
            keyHandler: globalThis.__lapisChineseState.clickKeyHandler,
            audio: Array.from(document.querySelectorAll(".audio-buttons button, .audio-buttons-alt button"))
                .map(element => element.textContent),
            tags: Array.from(document.querySelectorAll(".tags-container > .tags"))
                .map(element => element.textContent),
        }), detachedRootIndex);
        assert.equal(backResult.detachedText, "背面前的句子");
        assert.equal(backResult.keyHandler, null);
        assert.deepEqual(backResult.audio, [
            'sound` ${literal} "quote"',
            'sound` ${literal} "quote"',
            'sound` ${literal} "quote"',
        ]);
        assert.deepEqual(backResult.tags, ["tag`one", "tag${literal}", 'tag"three']);
        assert.deepEqual(pageErrors, []);
    } finally {
        await browser.close();
    }
});


test("keeps distinct definitions and confines the lightbox to the current card", async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage();
        await page.setContent('<div id="qa"></div>');
        const showBack = (primary, glossary) => page.evaluate(({source, primary, glossary}) => {
            const qa = document.getElementById("qa");
            globalThis.__lapisChineseState ??= {openCC: {Converter: () => value => value}};
            qa.innerHTML = `<div id="lapis">
                <div class="def-info"></div><div class="main-def"><div class="definition">
                    <div id="selection">  <br></div>
                    <div id="primary" data-display-name="Primary">${primary}</div>
                    <div id="glossaries" data-display-name="Glossary">${glossary}</div>
                </div></div>
                <div class="modal-bg"><div class="img-popup"></div></div>
            </div>`;
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
            return Array.from(document.querySelectorAll(".definition > div"), node => node.id);
        }, {source: backSource, primary, glossary});

        const dict = (name, text) => `<div><ol><li data-dictionary="${name}">${text}</li></ol></div>`;
        const first = dict("A", "first");
        for (const other of [dict("B", "second"), dict("A", "different sense")]) {
            assert.deepEqual(await showBack(first, other), ["primary", "glossaries"]);
            await page.keyboard.press("ArrowRight");
            assert.equal(await page.locator(".def-info").textContent(), "Glossary 2/2");
        }
        assert.deepEqual(await showBack(first, first), ["primary"]);
        assert.deepEqual(await showBack("<div><i>A</i>one</div>", "<div><i>A</i>two</div>"),
            ["primary", "glossaries"]);
        const image = '<a href="example"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="></a>';
        for (let i = 0; i < 2; i++) {
            assert.deepEqual(await showBack(image, ""), ["primary"]);
            await page.locator("#primary img").evaluate(image => image.click());
            await page.waitForSelector(".modal-bg.active img", {state: "attached", timeout: 2000});
            assert.equal(await page.locator("#qa #primary img").count(), 1);
            await renderPlainFront(page, "下一张");
            assert.equal(await page.evaluate(() => globalThis.__lapisChineseState.definitionKeyHandler), null);
        }
    } finally {
        await browser.close();
    }
});

test("relocates single-copy fields, hides duplicate dicts without style tags, and prevents lightbox close races", async () => {
    const browser = await launchBrowser();
    try {
        const css = readFileSync(new URL("../src/styling.css", import.meta.url), "utf8");
        const page = await browser.newPage();
        const pageErrors = [];
        page.on("pageerror", error => pageErrors.push(error.message));

        await page.setContent(`
            <style>
                ${css}
                :root {
                    --main-picture-position: "alt";
                    --sentence-position: "below";
                    --audio-buttons: "alt";
                }
            </style>
            <div class="card"><div id="qa"></div></div>
        `);

        const result = await page.evaluate(source => {
            const qa = document.getElementById("qa");
            const svgDataUrl = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='60'%3E%3C/svg%3E";
            qa.innerHTML = `
                <div id="lapis" lang="zh-Hans">
                    <header><div class="top-container"><span class="freq-dropdown"><svg width="15" height="15"></svg><div class="freq-list-container">HSK 1, &lt;b&gt;Raw&lt;/b&gt;</div></span></div></header>
                    <main>
                        <div class="def-header">
                            <div class="dh-vocab">
                                <div class="vocab">中国</div>
                                <div class="script-variants" hidden></div>
                                <div class="info"><div class="reading">zhōng guó</div><div class="audio-buttons"></div></div>
                            </div>
                            <div class="dh-image"><div class="image tappable"><img id="pic" src="${svgDataUrl}"></div></div>
                        </div>
                        <div class="sentence"><div class="image-alt tappable"></div>我住在<b>中国</b>。<div class="audio-buttons-alt"></div></div>
                        <div class="def-info">First Definition 1/?</div>
                        <div class="main-def">
                            <div class="edge tappable" id="edge-prev"></div>
                            <div class="edge tappable" id="edge-next"></div>
                            <div class="definition">
                                <div id="primary" data-display-name="Primary Definition">
                                    <div class="yomitan-glossary"><ol><li data-dictionary="CC-CEDICT">China</li></ol></div>
                                </div>
                                <div id="glossaries" data-display-name="Glossaries">
                                    <div class="yomitan-glossary"><ol>
                                        <li data-dictionary="CC-CEDICT">China</li>
                                        <li data-dictionary="OtherDict">Middle Kingdom</li>
                                    </ol></div>
                                </div>
                            </div>
                        </div>
                        <div class="sentence-alt"><div class="image-alt tappable"></div><div class="audio-buttons-alt"></div></div>
                        <div class="modal-bg tappable"><div class="img-popup"></div></div>
                    </main>
                </div>
                <div id="audio-button-source" hidden><button>play</button></div>
            `;
            globalThis.__lapisChineseState = {openCC: {Converter: () => value => value}};
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);

            return {
                sentenceAltText: document.querySelector(".sentence-alt")?.textContent.trim(),
                sentenceHasBold: Boolean(document.querySelector(".sentence b")),
                sentenceAltToneSpans: document.querySelectorAll(".sentence-alt b [class^='tone-']").length,
                pictureMovedToAlt: Boolean(document.querySelector(".sentence-alt .image-alt #pic")),
                pictureRemovedFromHeader: !document.querySelector(".dh-image #pic"),
                audioButtonCount: document.querySelectorAll(".audio-buttons button, .audio-buttons-alt button").length,
                activeAudioInSentenceAlt: document.querySelectorAll(".sentence-alt .audio-buttons-alt button").length,
                injectedStyleTag: Boolean(document.querySelector("style#hide-main-def")),
                duplicateDictRemoved: !document.querySelector('#glossaries li[data-dictionary="CC-CEDICT"]'),
                remainingGlossaryDicts: Array.from(
                    document.querySelectorAll("#glossaries li[data-dictionary]"),
                    li => li.dataset.dictionary,
                ),
                freqItems: Array.from(document.querySelectorAll(".freq-list-container li"), li => li.textContent),
                freqHasBoldElement: Boolean(document.querySelector(".freq-list-container b")),
            };
        }, backSource);

        assert.match(result.sentenceAltText, /我住在中国。/);
        assert.equal(result.sentenceHasBold, false);
        assert.equal(result.sentenceAltToneSpans, 2);
        assert.equal(result.pictureMovedToAlt, true);
        assert.equal(result.pictureRemovedFromHeader, true);
        assert.equal(result.audioButtonCount, 1);
        assert.equal(result.activeAudioInSentenceAlt, 1);
        assert.equal(result.injectedStyleTag, false);
        assert.equal(result.duplicateDictRemoved, true);
        assert.deepEqual(result.remainingGlossaryDicts, ["OtherDict"]);
        assert.deepEqual(result.freqItems, ["HSK 1", "<b>Raw</b>"]);
        assert.equal(result.freqHasBoldElement, false);

        // Frequency dropdown toggles on click and closes on outside click.
        await page.click(".freq-dropdown");
        assert.equal(await page.evaluate(() => document.querySelector(".freq-dropdown").classList.contains("open")), true);
        await page.click(".vocab");
        assert.equal(await page.evaluate(() => document.querySelector(".freq-dropdown").classList.contains("open")), false);

        // Open lightbox, close it, and immediately reopen within 300ms to verify close timer is cleared.
        await page.click("#pic");
        await page.waitForFunction(() => document.querySelector(".modal-bg")?.classList.contains("active"));
        await page.click(".modal-bg");
        await page.click("#pic");
        await page.waitForTimeout(400);
        const modalStillOpen = await page.evaluate(() => ({
            active: document.querySelector(".modal-bg")?.classList.contains("active"),
            hasImg: Boolean(document.querySelector(".img-popup img")),
        }));
        assert.equal(modalStillOpen.active, true);
        assert.equal(modalStillOpen.hasImg, true);

        // Pressing Escape closes the lightbox; modified ArrowRight does not cycle definitions.
        await page.keyboard.press("Escape");
        assert.equal(await page.evaluate(() => document.querySelector(".modal-bg").classList.contains("active")), false);
        const indexBefore = await page.evaluate(() => document.head.dataset.defIndex);
        await page.keyboard.press("Control+ArrowRight");
        assert.equal(await page.evaluate(() => document.head.dataset.defIndex), indexBefore);

        // Empty Click card stays non-interactive and does not blank out; Audio card masks <strong> and sets data-masked.
        await renderClickCard(page, "无句子", "   ");
        await page.click("#click");
        await page.keyboard.press("c");
        const emptyClick = await page.evaluate(() => ({
            text: document.getElementById("click").textContent.trim(),
            interactive: document.getElementById("click").dataset.interactive ?? null,
        }));
        assert.equal(emptyClick.text, "无句子");
        assert.equal(emptyClick.interactive, null);

        const audioCheck = await page.evaluate(source => {
            const qa = document.getElementById("qa");
            qa.innerHTML = '<div id="lapis"><div id="audio"><div class="front-sentence">我住在<strong>中国</strong>和<b>北京</b>。</div></div></div>';
            const script = document.createElement("script");
            script.textContent = source;
            qa.appendChild(script);
            return {
                masked: document.getElementById("audio").dataset.masked,
                text: document.querySelector("#audio .front-sentence").textContent,
            };
        }, frontSource);
        assert.equal(audioCheck.masked, "true");
        assert.equal(audioCheck.text, "我住在[...]和[...]。");

        assert.deepEqual(pageErrors, []);
    } finally {
        await browser.close();
    }
});
