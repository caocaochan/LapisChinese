import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";


const backTemplate = readFileSync(new URL("../src/back.html", import.meta.url), "utf8");
const startMarker = "// <tone-coloring>";
const endMarker = "// </tone-coloring>";
const start = backTemplate.indexOf(startMarker);
const end = backTemplate.indexOf(endMarker);
assert.notEqual(start, -1, "tone-coloring start marker is missing");
assert.notEqual(end, -1, "tone-coloring end marker is missing");

const source = `${backTemplate.slice(start + startMarker.length, end)}
globalThis.__toneApi = {parsePinyinTones, segmentCompactPinyin, toneSequenceForExpression, parseReading};`;
const context = vm.createContext({});
new vm.Script(source, {filename: "tone-coloring.js"}).runInContext(context);
const {parsePinyinTones, segmentCompactPinyin, toneSequenceForExpression, parseReading} = context.__toneApi;
const plain = value => value === null ? null : Array.from(value);


test("parses diacritic Pinyin", () => {
    assert.deepEqual(plain(parsePinyinTones("zhōng guó")), [1, 2]);
    assert.deepEqual(plain(parsePinyinTones("nǚ ér")), [3, 2]);
    assert.deepEqual(plain(parsePinyinTones("xī'ān")), [1, 1]);
});

test("parses below-vowel Pinyin annotations using written tones and preserves source ranges", () => {
    const cases = [
        ["一定", "yị̄dìng", ["yị̄", "dìng"], [1, 4]],
        ["一样", "yị̄yàng", ["yị̄", "yàng"], [1, 4]],
        ["一共", "yị̄gòng", ["yị̄", "gòng"], [1, 4]],
        ["不但", "bụ̀dàn", ["bụ̀", "dàn"], [4, 4]],
        ["不像话", "bụ̀ xiànghuà", ["bụ̀", "xiàng", "huà"], [4, 4, 4]],
        ["妈妈", "mạ̄ ma", ["mạ̄", "ma"], [1, 5]],
        ["一起", "yī̠qǐ", ["yī̠", "qǐ"], [1, 3]],
        ["一起", "yī̠ qǐ", ["yī̠", "qǐ"], [1, 3]],
    ];
    for (const [expression, reading, texts, tones] of cases) {
        for (const form of [null, "NFC", "NFD"]) {
            const normalize = text => form ? text.normalize(form) : text;
            const input = `  ${normalize(reading)}  `;
            const parsed = parseReading(input, tones.length);
            assert.ok(parsed, input);
            assert.deepEqual(plain(toneSequenceForExpression(expression, input)), tones, input);
            assert.deepEqual(Array.from(parsed, value => value.tone), tones, input);
            assert.deepEqual(Array.from(parsed, value => value.text), texts.map(normalize), input);
            let previousEnd = 0;
            for (const value of parsed) {
                const expectedStart = input.indexOf(value.text, previousEnd);
                assert.equal(value.start, expectedStart, input);
                assert.equal(value.end, expectedStart + value.text.length, input);
                assert.equal(input.slice(value.start, value.end), value.text, input);
                previousEnd = value.end;
            }
        }
    }
});

test("rejects detached leading combining marks in Pinyin", () => {
    for (const mark of ["\u0320", "\u0323", "\u0304", "\u0308"]) {
        assert.equal(parseReading(`${mark}yi`, 1), null);
        assert.equal(parseReading(`yī ${mark}qǐ`, 2), null);
        assert.equal(parseReading(`${mark}yi1`, 1), null);
    }
    assert.equal(parsePinyinTones("yi\u0320"), null);
    assert.equal(parsePinyinTones("yī̠2"), null);
    assert.equal(parsePinyinTones("yī\u0331"), null);
});

test("dot-below tolerance retains Pinyin validation", () => {
    assert.equal(parsePinyinTones("yị"), null);
    assert.deepEqual(plain(parsePinyinTones("mā yị")), [1, 5]);
    assert.equal(parsePinyinTones("yị̄2"), null);
    assert.equal(parsePinyinTones("bụ̀2"), null);
    assert.equal(parsePinyinTones("yị̄\u0301"), null);
    assert.equal(parsePinyinTones("yị̄\u0307"), null);
    assert.equal(toneSequenceForExpression("一定啊", "yị̄ dìng"), null);
    assert.equal(toneSequenceForExpression("西安", "xị̄ān"), null);
});

test("segments compact diacritic Pinyin from the expression length", () => {
    assert.deepEqual(plain(toneSequenceForExpression("华发", "huáfà")), [2, 4]);
    assert.deepEqual(plain(toneSequenceForExpression("中国", "zhōngguó")), [1, 2]);
    assert.deepEqual(plain(toneSequenceForExpression("朋友", "péngyou")), [2, 5]);
});

test("requires separators before non-initial a, o, and e syllables", () => {
    assert.deepEqual(
        plain(segmentCompactPinyin("pángēncuòjié", 4)),
        ["pán", "gēn", "cuò", "jié"],
    );
    assert.deepEqual(
        plain(segmentCompactPinyin("páng’ēncuòjié", 4)),
        ["páng", "ēn", "cuò", "jié"],
    );
    assert.deepEqual(
        plain(segmentCompactPinyin("páng-ēncuòjié", 4)),
        ["páng", "ēn", "cuò", "jié"],
    );
    assert.deepEqual(
        plain(segmentCompactPinyin("páng ēncuòjié", 4)),
        ["páng", "ēn", "cuò", "jié"],
    );
    assert.deepEqual(plain(segmentCompactPinyin("chángān", 2)), ["chán", "gān"]);
    assert.deepEqual(plain(segmentCompactPinyin("cháng'ān", 2)), ["cháng", "ān"]);
    assert.deepEqual(plain(toneSequenceForExpression("长安", "chángān")), [2, 1]);
    assert.equal(segmentCompactPinyin("xīān", 2), null);
    assert.deepEqual(plain(segmentCompactPinyin("xī'ān", 2)), ["xī", "ān"]);
    assert.deepEqual(plain(toneSequenceForExpression("盘根错节", "pángēncuòjié")), [2, 1, 4, 2]);
});

test("parses spaced and compact numbered Pinyin", () => {
    assert.deepEqual(plain(parsePinyinTones("ni3 hao3")), [3, 3]);
    assert.deepEqual(plain(parsePinyinTones("ni3hao3")), [3, 3]);
    assert.deepEqual(plain(parsePinyinTones("zhong1guo2")), [1, 2]);
});

test("accepts common u-diaeresis spellings", () => {
    assert.deepEqual(plain(parsePinyinTones("lǜ sè")), [4, 4]);
    assert.deepEqual(plain(parsePinyinTones("lv4 se4")), [4, 4]);
    assert.deepEqual(plain(parsePinyinTones("lu:4 se4")), [4, 4]);
});

test("handles explicit and implicit neutral tones", () => {
    assert.deepEqual(plain(parsePinyinTones("peng2 you5")), [2, 5]);
    assert.deepEqual(plain(parsePinyinTones("peng2 you0")), [2, 5]);
    assert.deepEqual(plain(parsePinyinTones("mā ma")), [1, 5]);
    assert.deepEqual(plain(parsePinyinTones("peng2 you")), [2, 5]);
});

test("maps only Han characters and ignores punctuation or Latin content", () => {
    assert.deepEqual(plain(toneSequenceForExpression("你好！", "nǐ hǎo")), [3, 3]);
    assert.deepEqual(plain(toneSequenceForExpression("第1个", "di4 ge4")), [4, 4]);
    assert.deepEqual(plain(toneSequenceForExpression("𠮷野家", "jí yě jiā")), [2, 3, 1]);
});

test("aligns erhua only with a following 儿 or 兒, preserving ordinary er and r initials", () => {
    for (const reading of ["yī huì r", "yī huì r5", "yi1 hui4 r0", "yi1hui4r5",
        "yī huìr", "yīhuìr", "yīhuì r", "YĪ HUÌ R", "yi1huir4", "yi1hui4r"]) {
        for (const expression of ["一会儿", "一會兒！"]) {
            assert.deepEqual(plain(toneSequenceForExpression(expression, reading)), [1, 4, 5], reading);
        }
    }
    assert.deepEqual(plain(toneSequenceForExpression("花儿", "huār")), [1, 5]);
    assert.deepEqual(plain(toneSequenceForExpression("好玩儿的", "hǎowánrde")), [3, 2, 5, 5]);
    assert.deepEqual(plain(toneSequenceForExpression("玩儿玩儿", "wan2rwan2r")), [2, 5, 2, 5]);
    assert.deepEqual(plain(toneSequenceForExpression("花人", "huārén")), [1, 2]);
    assert.deepEqual(plain(toneSequenceForExpression("女兒", "nǚ ér")), [3, 2]);
    assert.deepEqual(plain(toneSequenceForExpression("儿童", "értóng")), [2, 2]);
    assert.deepEqual(plain(toneSequenceForExpression("儿子", "er2zi5")), [2, 5]);
    assert.deepEqual(plain(toneSequenceForExpression("鹅儿", "e2r")), [2, 5]);
    assert.equal(toneSequenceForExpression("鹅儿", "ér"), null);
    assert.deepEqual(plain(toneSequenceForExpression("儿", "r")), [5]);
    assert.deepEqual(plain(toneSequenceForExpression("兒", " R5 ")), [5]);
    assert.deepEqual(plain(toneSequenceForExpression("儿", "r0")), [5]);
    assert.deepEqual(plain(toneSequenceForExpression("儿", "ér")), [2]);
    for (const [expression, reading] of [["花儿", "huā r1"], ["人", "r5"], ["中国", "zhōng r"],
        ["儿", "r2"], ["儿子", "r zi3"],
        ["花儿", "huā r3"], ["花儿", "huār3"], ["花儿儿", "huā r r"], ["花儿", "hua r"],
        ["花儿", "huā ŕ"], ["花人", "huār"], ["一会儿", "yī huì"], ["花儿", "huār/huā"]]) {
        assert.equal(toneSequenceForExpression(expression, reading), null, reading);
    }
    assert.equal(parsePinyinTones("r5"), null);
    assert.equal(segmentCompactPinyin("huār", 2), null);
});

test("tone numbers also separate vowels when another chunk needs segmentation", () => {
    assert.deepEqual(plain(toneSequenceForExpression("西安人民", "xi1an1rénmín")), [1, 1, 2, 2]);
    assert.equal(toneSequenceForExpression("西安人民", "xīānrénmín"), null);
});

test("fails closed for ambiguous or unsafe input", () => {
    assert.equal(parsePinyinTones("zhong guo"), null);
    assert.equal(parsePinyinTones("cháng / zhǎng"), null);
    assert.equal(parsePinyinTones("mā2"), null);
    assert.equal(toneSequenceForExpression("中国人", "zhōng guó"), null);
    assert.equal(toneSequenceForExpression("hello", "he2 llo5"), null);
});

test("colors the screenshot's spaced and compact Zhuyin readings", () => {
    for (const reading of ["ㄕㄨㄟˇ ㄇㄨˇ ㄧㄚˋ ㄇㄣˊ", "ㄕㄨㄟˇㄇㄨˇㄧㄚˋㄇㄣˊ"]) {
        assert.deepEqual(plain(toneSequenceForExpression("水母亞門", reading)), [3, 3, 4, 2]);
    }
});

test("parses all Zhuyin tones and omitted first-tone marks", () => {
    assert.deepEqual(plain(toneSequenceForExpression("媽麻馬罵嗎", "ㄇㄚˉ ㄇㄚˊ ㄇㄚˇ ㄇㄚˋ ˙ㄇㄚ")), [1, 2, 3, 4, 5]);
    assert.deepEqual(plain(toneSequenceForExpression("天空", "ㄊㄧㄢㄎㄨㄥ")), [1, 1]);
    assert.deepEqual(plain(toneSequenceForExpression("中國", "ㄓㄨㄥㄍㄨㄛˊ")), [1, 2]);
    assert.deepEqual(plain(toneSequenceForExpression("知吃詩日字次四", "ㄓ ㄔ ㄕ ㄖˋ ㄗˋ ㄘˋ ㄙˋ")), [1, 1, 1, 4, 4, 4, 4]);
    assert.deepEqual(plain(toneSequenceForExpression("女兒", "ㄋㄩˇ ㄦˊ")), [3, 2]);
});

test("accepts neutral dots only with unambiguous attachment", () => {
    for (const reading of ["ㄇㄚ ˙ㄇㄚ", "ㄇㄚ ㄇㄚ˙", "ㄇㄚˉ˙ㄇㄚ", "ㄇㄚˉㄇㄚ˙"]) {
        assert.deepEqual(plain(toneSequenceForExpression("媽媽", reading)), [1, 5], reading);
    }
    assert.deepEqual(plain(toneSequenceForExpression("朋友", "ㄆㄥˊ˙ㄧㄡ")), [2, 5]);
    assert.deepEqual(plain(toneSequenceForExpression("嗎", "˙ㄇㄚ")), [5]);
    assert.deepEqual(plain(toneSequenceForExpression("嗎", "ㄇㄚ˙")), [5]);
    assert.equal(toneSequenceForExpression("媽媽", "ㄇㄚ˙ㄇㄚ"), null);
});

test("preserves source offsets and separators in both reading scripts", () => {
    const cases = [
        ["  ㄕㄨㄟˇ\u00a0ㄇㄨˇ—ㄧㄚˋ’ㄇㄣˊ  ", ["ㄕㄨㄟˇ", "ㄇㄨˇ", "ㄧㄚˋ", "ㄇㄣˊ"], [3, 3, 4, 2]],
        ["  shuǐ\tmǔ-yà’mén  ", ["shuǐ", "mǔ", "yà", "mén"], [3, 3, 4, 2]],
        ["nǚ'ér".normalize("NFD"), ["nǚ".normalize("NFD"), "ér".normalize("NFD")], [3, 2]],
        ["huáfà".normalize("NFD"), ["huá".normalize("NFD"), "fà".normalize("NFD")], [2, 4]],
        ["ni3hao3", ["ni3", "hao3"], [3, 3]],
        ["lu:4 se4", ["lu:4", "se4"], [4, 4]],
    ];
    for (const [reading, texts, tones] of cases) {
        const parsed = parseReading(reading, texts.length);
        assert.ok(parsed, reading);
        assert.deepEqual(Array.from(parsed, value => value.text), texts);
        assert.deepEqual(Array.from(parsed, value => value.tone), tones);
        let previousEnd = 0;
        for (const value of parsed) {
            assert.ok(value.start >= previousEnd);
            assert.equal(reading.slice(value.start, value.end), value.text);
            previousEnd = value.end;
        }
    }
    assert.deepEqual(JSON.parse(JSON.stringify(parseReading(" nu\u0308\u030c e\u0301r ", 2))), [
        {text: "nu\u0308\u030c", tone: 3, start: 1, end: 5},
        {text: "e\u0301r", tone: 2, start: 6, end: 9},
    ]);
});

test("rejects malformed, ambiguous, mixed, and unsupported Zhuyin readings", () => {
    for (const reading of ["ㄅ", "ㄐㄚ", "ㄅㄩ", "ㄇㄇㄚ", "ㄚㄧ", "ㄇㄚˊˇ", "˙ㄇㄚ˙", "˙˙ㄇㄚ", "ㄇㄚ1", "ㄇㄚ5", "ㆠ", "ㄪ", "ㄇㄚ/ㄇㄚˊ", "ㄇㄚ，ㄇㄚˊ", "ˇ", ""]) {
        assert.equal(parseReading(reading, 1), null, reading);
    }
    assert.equal(parseReading("ㄇㄚ mā", 2), null);
    assert.equal(parseReading("ㄇㄚˊ", 2), null);
    assert.equal(parseReading("ㄇㄚˊ ㄇㄚˊ", 1), null);
    assert.equal(parseReading("ㄓㄨㄢ", 2), null); // ㄓ + ㄨㄢ or ㄓㄨ + ㄢ.
});

test("segments long branching compact Pinyin without exponential backtracking", () => {
    const start = performance.now();
    assert.deepEqual(
        plain(segmentCompactPinyin("zhōngguórénmíngònghéguówàijiāobù", 10)),
        ["zhōng", "guó", "rén", "mín", "gòng", "hé", "guó", "wài", "jiāo", "bù"],
    );
    // Repeated -n/-ng syllables with an unmatchable trailing syllable count
    // would blow up exponentially without memoization.
    const unmatchable = "pángēn".repeat(8);
    assert.equal(segmentCompactPinyin(unmatchable, 17), null);
    const elapsedMs = performance.now() - start;
    assert.ok(elapsedMs < 200, `Expected fast memoized segmentation, took ${elapsedMs.toFixed(1)}ms`);
});

test("supports middle-dot separators in Pinyin and Zhuyin readings", () => {
    const pinyin = parseReading("hā lì · bō tè", 4);
    assert.ok(pinyin);
    assert.deepEqual(Array.from(pinyin, s => s.tone), [1, 4, 1, 4]);
    assert.deepEqual(Array.from(pinyin, s => s.text), ["hā", "lì", "bō", "tè"]);
    assert.deepEqual(plain(toneSequenceForExpression("哈利·波特", "hā lì · bō tè")), [1, 4, 1, 4]);

    const zhuyin = parseReading("ㄏㄚ ㄌㄧˋ ‧ ㄅㄛ ㄊㄜˋ", 4);
    assert.ok(zhuyin);
    assert.deepEqual(Array.from(zhuyin, s => s.tone), [1, 4, 1, 4]);
    assert.deepEqual(Array.from(zhuyin, s => s.text), ["ㄏㄚ", "ㄌㄧˋ", "ㄅㄛ", "ㄊㄜˋ"]);
    assert.deepEqual(plain(toneSequenceForExpression("哈利‧波特", "ㄏㄚ ㄌㄧˋ ‧ ㄅㄛ ㄊㄜˋ")), [1, 4, 1, 4]);
});
