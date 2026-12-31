const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const source = readFileSync(__dirname + "/script.js", "utf8");

function calculator(storage, clipboard) {
    let value = "";
    let focused = null;
    const display = {
        focus() { focused = this; },
        get value() { return value; },
        set value(next) { value = String(next); },
    };
    const resultStatus = { textContent: "" };
    const historyStatus = { textContent: "" };
    const memoryValue = { textContent: "" };
    const nodes = new Map([["display", display], ["result-status", resultStatus], ["history-status", historyStatus], ["memory-value", memoryValue]]);
    const makeNode = () => ({
        nodes: [], textContent: "",
        get children() { return this.nodes; },
        get lastElementChild() { return this.nodes.at(-1); },
        focus() { focused = this; },
        contains(target) { return this === target || this.nodes.some(node => node.contains(target)); },
        setAttribute() {},
        addEventListener(_name, callback) { this.click = callback; },
        append(node) { this.nodes.push(node); },
        replaceChildren() { this.nodes = []; },
    });
    const history = makeNode();
    nodes.set("history", history);
    nodes.set("clear-history", { disabled: false });
    const historyCopy = { disabled: false, focus() { focused = this; } };
    nodes.set("copy-history", historyCopy);
    const listeners = new Map();
    const context = vm.createContext({
        localStorage: storage,
        window: { addEventListener: (type, callback) => listeners.set(type, callback) },
        navigator: { clipboard },
        document: {
            get activeElement() { return focused; },
            getElementById: (id) => nodes.get(id),
            createElement: makeNode,
            addEventListener: (type, callback) => listeners.set(type, callback),
        },
    });
    vm.runInContext(source, context);
    return { context, display, listeners, resultStatus, historyStatus, history, historyCopy, memoryValue, focused: () => focused };
}

test("respects precedence and left-to-right evaluation", () => {
    const { context } = calculator();
    assert.equal(context.evaluateExpression("3+4*5"), 23);
    assert.equal(context.evaluateExpression("12/3/2"), 2);
    assert.equal(context.evaluateExpression("9%4"), 1);
});

test("supports signs, decimals and scientific notation", () => {
    const { context } = calculator();
    assert.equal(context.evaluateExpression("-3*-.5"), 1.5);
    assert.equal(context.evaluateExpression("1e-7*2"), 2e-7);
});

test("shows an error for an incomplete or non-finite result and recovers", () => {
    const { context, display } = calculator();
    for (const input of ["6+", "2/0", "0/0", "1..2"]) {
        display.value = input;
        context.calculate();
        assert.equal(display.value, input);
        context.clearDisplay();
        context.append("8");
        assert.equal(display.value, "8");
    }
});

test("supports delete, clear and calculate on the keypad", () => {
    const { context, display } = calculator();
    for (const token of "12+35") context.append(token);
    context.del();
    context.calculate();
    assert.equal(display.value, "15");
    context.clearDisplay();
    context.calculate();
    assert.equal(display.value, "");
});

test("keyboard shortcuts use the same controls and preserve button activation", () => {
    const { display, listeners } = calculator();
    const keydown = listeners.get("keydown");

    function press(key, fields = {}) {
        let prevented = false;
        keydown({ key, preventDefault: () => { prevented = true; }, ...fields });
        return prevented;
    }

    for (const key of ["(", "7", "+", "2", ")", "Enter"]) assert.equal(press(key), true);
    assert.equal(display.value, "9");
    assert.equal(press("Enter", { target: { tagName: "BUTTON" } }), false);
    assert.equal(press("c", { ctrlKey: true }), false);
    assert.equal(display.value, "9");
    assert.equal(press("Backspace"), true);
    assert.equal(display.value, "");
});

test("starts a fresh expression for a digit after a result but chains an operator", () => {
    const { context, display } = calculator();
    for (const token of "9-3") context.append(token);
    context.calculate();
    for (const token of "*2") context.append(token);
    context.calculate();
    assert.equal(display.value, "12");
    context.append("4");
    assert.equal(display.value, "4");
});

test("groups nested and signed parentheses and rejects incomplete groups", () => {
    const { context } = calculator();
    assert.equal(context.evaluateExpression("2*(3+(4*2))"), 22);
    assert.equal(context.evaluateExpression("-(2+3)*4"), -20);
    for (const input of ["()", "(2+3", "2+3)", "2(3)"]) {
        assert.throws(() => context.evaluateExpression(input));
    }
});

test("announces results and errors through the live output", () => {
    const { context, display, resultStatus } = calculator();
    display.value = "3+4";
    context.calculate();
    assert.equal(resultStatus.textContent, "Result: 7");
    display.value = "2/0";
    context.calculate();
    assert.equal(resultStatus.textContent, "Error: check the expression. Edit or clear it.");
    context.clearDisplay();
    assert.equal(resultStatus.textContent, "");
});

test("an opening group after a result starts a new calculation", () => {
    const { context, display } = calculator();
    for (const token of "1+2") context.append(token);
    context.calculate();
    for (const token of "(8-2)/3") context.append(token);
    context.calculate();
    assert.equal(display.value, "2");
});

test("shows only the latest eight successful, distinct consecutive calculations", () => {
    const { context, display, history } = calculator();
    for (let i = 1; i <= 10; i++) {
        display.value = `${i}+1`;
        context.calculate();
    }
    for (const expression of ["10+1", "11", "2/0"]) {
        display.value = expression;
        context.calculate();
    }
    assert.equal(history.nodes.length, 8);
    assert.equal(history.nodes[0].nodes[0].textContent, "10+1 = 11");
    assert.equal(history.nodes.at(-1).nodes[0].textContent, "3+1 = 4");
});

test("restores validated history across page starts and handles disabled storage", () => {
    const data = new Map();
    const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
    const first = calculator(storage);
    first.display.value = "8/4";
    first.context.calculate();
    const key = [...data.keys()][0];
    const rows = JSON.parse(data.get(key));
    data.set(key, JSON.stringify([null, { expression: "1/0", result: "Infinity" }, ...rows]));
    const second = calculator(storage);
    assert.equal(second.history.nodes.length, 1);
    assert.equal(second.history.nodes[0].nodes[0].textContent, "8/4 = 2");
});

test("reuses a prior expression without inserting a duplicate history entry", () => {
    const { context, display, history } = calculator();
    display.value = "3+5";
    context.calculate();
    display.value = "4*3";
    context.calculate();
    history.nodes[1].nodes[0].click();
    assert.equal(display.value, "3+5");
    assert.equal(history.nodes.length, 2);
    context.append("0");
    assert.equal(display.value, "3+50");
});

test("clearing history leaves the current result intact and persists an empty list", () => {
    const data = new Map();
    const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
    const { context, display, history } = calculator(storage);
    display.value = "5*5";
    context.calculate();
    context.clearHistory();
    assert.equal(display.value, "25");
    assert.equal(history.nodes.length, 0);
    assert.equal(calculator(storage).history.nodes.length, 0);
});

test("the keypad enforces the parser's expression limit without truncation", () => {
    const { context, display, resultStatus } = calculator();
    display.value = "1".repeat(1000);
    context.append("2");
    assert.equal(display.value, "1".repeat(1000));
    assert.equal(resultStatus.textContent, "Expression is too long.");
    context.del();
    context.append("2");
    assert.equal(display.value.length, 1000);
});

test("loads eight distinct valid history entries even after malformed records", () => {
    const rows = [null, ...Array.from({length: 10}, (_, i) => ({ expression: (i + 1) + "+1", result: String(i + 2) }))];
    rows.splice(2, 0, rows[1]);
    const { history } = calculator({ getItem: () => JSON.stringify(rows) });
    assert.equal(history.nodes.length, 8);
    assert.equal(history.nodes.at(-1).nodes[0].textContent, "8+1 = 9");
});

test("recalculating an older expression moves it to the top without duplication", () => {
    const { context, display, history } = calculator();
    for (const value of ["1+2", "2+3", "1+2"]) {
        display.value = value;
        context.calculate();
    }
    assert.equal(history.nodes.length, 2);
    assert.equal(history.nodes[0].nodes[0].textContent, "1+2 = 3");
});

test("removes one calculation and persists the remaining history", () => {
    const data = new Map();
    const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
    const { context, display, history } = calculator(storage);
    for (const value of ["1+2", "2+3"]) { display.value = value; context.calculate(); }
    history.nodes[0].nodes[1].click();
    assert.equal(display.value, "5");
    assert.equal(history.nodes.length, 1);
    assert.equal(calculator(storage).history.nodes[0].nodes[0].textContent, "1+2 = 3");
});

test("editing clears the old result or error announcement", () => {
    const { context, display, resultStatus } = calculator();
    display.value = "2+2"; context.calculate(); context.append("+");
    assert.equal(resultStatus.textContent, "");
    display.value = "1/0"; context.calculate(); context.del();
    assert.equal(resultStatus.textContent, "");
});

test("rejects overflowing operands rather than silently using infinity", () => {
    const { context } = calculator();
    assert.throws(() => context.evaluateExpression("1e999"));
    assert.throws(() => context.evaluateExpression("1/1e999"));
});

test("supports chained unary signs, including after an operator", () => {
 const {context}=calculator();
 assert.equal(context.evaluateExpression("--2"),2); assert.equal(context.evaluateExpression("2*--3"),6); assert.equal(context.evaluateExpression("2---3"),-1); assert.throws(()=>context.evaluateExpression("2*--"));
});

test("enters scientific exponents with the same keyboard handler",()=>{ const {display,listeners}=calculator(); for(const key of ["1","E","-","3","Enter"]) listeners.get("keydown")({key,preventDefault(){}}); assert.equal(display.value,"0.001"); });

test("copies current display and handles clipboard failures",async()=>{let copied;const {context,display,resultStatus}=calculator(null,{writeText:async v=>{copied=v;}});display.value="42";await context.copyDisplay();assert.equal(copied,"42");assert.equal(resultStatus.textContent,"Copied: 42"); display.value="Error";await context.copyDisplay();assert.equal(resultStatus.textContent,"Nothing to copy.");const other=calculator();other.display.value="2";await other.context.copyDisplay();assert.match(other.resultStatus.textContent,/Clipboard unavailable/);});

test("paste imports mathematical symbols and rejects unrelated text",()=>{const {context,display,listeners,resultStatus}=calculator();let prevented=false;const paste=(value,target=display)=>listeners.get("paste")({target,clipboardData:{getData:()=>value},preventDefault(){prevented=true;}});paste(" 8 ÷ 2 × 3 − 1 ");assert.equal(prevented,true);assert.equal(display.value,"8/2*3-1");context.calculate();assert.equal(display.value,"11");paste("1 2");assert.equal(display.value,"11");paste("hello");assert.match(resultStatus.textContent,/valid expression/);prevented=false;paste("4",{});assert.equal(prevented,false);});

test("power has standard precedence and associates right",()=>{const {context,display,listeners}=calculator();assert.equal(context.evaluateExpression("2^3^2"),512);assert.equal(context.evaluateExpression("-2^2"),-4);assert.equal(context.evaluateExpression("(-2)^2"),4);assert.equal(context.evaluateExpression("2^-3"),.125);assert.equal(context.evaluateExpression("2*3^2"),18);assert.throws(()=>context.evaluateExpression("10^1000"));for(const key of ["2","^","3","Enter"])listeners.get("keydown")({key,preventDefault(){}});assert.equal(display.value,"8");});

test("a delayed clipboard action does not overwrite a newer calculation",async()=>{let finish;const {context,display,resultStatus}=calculator(null,{writeText:()=>new Promise(resolve=>{finish=resolve;})});display.value="9";const pending=context.copyDisplay();context.clearDisplay();display.value="2+3";context.calculate();finish();await pending;assert.equal(resultStatus.textContent,"Result: 5");});

test("stale clipboard feedback is cancelled even when the same number is recalculated",async()=>{let finish;const {context,display,resultStatus}=calculator(null,{writeText:()=>new Promise(resolve=>{finish=resolve;})});display.value="9";const pending=context.copyDisplay();context.clearDisplay();display.value="3*3";context.calculate();assert.equal(display.value,"9");finish();await pending;assert.equal(resultStatus.textContent,"Result: 9");});

test("memory adds and subtracts expressions, recalls without changing history, and clears independently",()=>{const {context,display,history,resultStatus}=calculator();display.value="4*3";context.changeMemory(1);assert.equal(display.value,"4*3");display.value="2+1";context.changeMemory(-1);context.clearDisplay();context.recallMemory();assert.equal(display.value,"9");assert.equal(history.nodes.length,0);assert.equal(resultStatus.textContent,"Memory recalled: 9");context.append("*");context.append("2");context.calculate();assert.equal(display.value,"18");context.clearMemory();assert.equal(display.value,"18");context.recallMemory();assert.equal(display.value,"0");});
test("invalid operands and overflow cannot corrupt calculator memory",()=>{const {context,display,resultStatus}=calculator();display.value="1e308";context.changeMemory(1);context.changeMemory(1);assert.match(resultStatus.textContent,/Memory unchanged/);display.value="1/0";context.changeMemory(-1);context.recallMemory();assert.equal(display.value,"1e+308");context.append("2");assert.equal(display.value,"2");});


test("history reuse returns keyboard focus to display", () => {
    const ui = calculator();
    ui.display.value = "2+3"; ui.context.calculate();
    ui.history.nodes[0].nodes[0].click();
    assert.equal(ui.focused(), ui.display);
    ui.listeners.get("keydown")({key:"Enter",target:ui.display,preventDefault(){}});
    assert.equal(ui.display.value, "5");
});

test("history removal keeps focus on remaining removal button or display", () => {
    const ui = calculator();
    for (const expression of ["2+3","4+5"]) { ui.display.value=expression; ui.context.calculate(); }
    ui.history.nodes[0].nodes[1].click();
    assert.equal(ui.focused(), ui.history.nodes[0].nodes[1]);
    ui.history.nodes[0].nodes[1].click();
    assert.equal(ui.focused(), ui.display);
});
test("clearing history restores focus to the display", () => {
    const ui = calculator(); ui.display.value="2+3"; ui.context.calculate(); ui.context.clearHistory();
    assert.equal(ui.focused(), ui.display);
});

test("recognized shortcuts move button focus to the expression, preserving native Enter", () => {
    const ui = calculator(); const press=ui.listeners.get("keydown");
    let prevented=false;
    press({key:"Enter",target:{tagName:"BUTTON"},preventDefault(){prevented=true;}});
    assert.equal(prevented,false); assert.equal(ui.focused(),null);
    press({key:"2",target:{tagName:"BUTTON"},preventDefault(){prevented=true;}});
    assert.equal(prevented,true); assert.equal(ui.focused(),ui.display);
    press({key:"+",target:ui.display,preventDefault(){}});
    press({key:"3",target:ui.display,preventDefault(){}});
    press({key:"Enter",target:ui.display,preventDefault(){}});
    assert.equal(ui.display.value,"5");
});

test("failed calculation retains the draft for correction instead of destroying it",()=>{
    const {context,display,history,resultStatus}=calculator();
    for(const key of "1234*") context.append(key);
    context.calculate(); assert.equal(display.value,"1234*");
    assert.match(resultStatus.textContent,/Error/); assert.equal(history.nodes.length,0);
    context.append("2"); context.calculate();
    assert.equal(display.value,"2468"); assert.equal(history.nodes.length,1);
    display.value="567/0";context.calculate(); context.del(); context.append("3"); context.calculate();
    assert.equal(display.value,"189");
});

test("stale tabs merge the latest shared history before recording or removing", () => {
    const data = new Map();
    const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key,value) };
    const first = calculator(storage), second = calculator(storage);
    first.display.value = "1+2"; first.context.calculate();
    second.display.value = "3+4"; second.context.calculate();
    assert.deepEqual(second.history.nodes.map(n=>n.nodes[0].textContent), ["3+4 = 7","1+2 = 3"]);
    first.history.nodes[0].nodes[1].click();
    assert.deepEqual(calculator(storage).history.nodes.map(n=>n.nodes[0].textContent), ["3+4 = 7"]);
});

test("storage events refresh the visible list without discarding a display draft", () => {
    const data = new Map();
    const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key,value) };
    const first=calculator(storage); first.display.value="1+2"; first.context.calculate();
    const second=calculator(storage); second.display.value="9*"; second.history.nodes[0].nodes[1].focus();
    first.context.clearHistory();
    second.listeners.get("storage")({key:"calculator:history:v1",storageArea:storage});
    assert.equal(second.history.nodes.length,0);
    assert.equal(second.display.value,"9*");
    assert.equal(second.focused(),second.display);
});

test("failed persistence retains in-memory history without overwriting later remote edits", () => {
    const data = new Map();
    let fail = false;
    const storage = { getItem: key => data.get(key), setItem: (key,value) => { if(fail) throw new Error("quota"); data.set(key,value); } };
    const first=calculator(storage), second=calculator(storage);
    fail=true; first.display.value="1+2";first.context.calculate(); fail=false;
    second.display.value="3+4";second.context.calculate();
    first.display.value="5+6";first.context.calculate();
    assert.deepEqual(first.history.nodes.map(n=>n.nodes[0].textContent),["5+6 = 11","1+2 = 3"]);
    assert.deepEqual(calculator(storage).history.nodes.map(n=>n.nodes[0].textContent),["3+4 = 7"]);
});


test("keyboard edits a selected range or the current caret without discarding other operands", () => {
    const ui = calculator();
    ui.display.setSelectionRange = (start, end) => { ui.display.selectionStart = start; ui.display.selectionEnd = end; };
    const key = key => ui.listeners.get("keydown")({ key, target: ui.display, preventDefault() {} });
    ui.display.value = "12+345";
    ui.display.setSelectionRange(3, 5);
    key("6");
    assert.equal(ui.display.value, "12+65");
    assert.equal(ui.display.selectionStart, 4);
    key("Delete");
    assert.equal(ui.display.value, "12+6");
    ui.display.setSelectionRange(2, 2);
    key("Backspace");
    assert.equal(ui.display.value, "1+6");
    ui.display.setSelectionRange(0, 3);
    key("7");
    assert.equal(ui.display.value, "7");
});
test("result chaining appends operators and a selected result can be replaced", () => {
    const ui = calculator();
    ui.display.setSelectionRange = (start, end) => { ui.display.selectionStart = start; ui.display.selectionEnd = end; };
    const key = key => ui.listeners.get("keydown")({key,target:ui.display,preventDefault(){}});
    ui.display.value = "2+3"; ui.context.calculate();
    ui.display.setSelectionRange(0,0); key("*"); key("2"); key("Enter");
    assert.equal(ui.display.value, "10");
    ui.display.setSelectionRange(0,2); key("9");
    assert.equal(ui.display.value,"9");
});


test("copies only the latest successful history as plain text without changing the display", async () => {
    const copied=[];
    const ui=calculator(null,{writeText:async text=>{copied.push(text);}});
    assert.equal(ui.historyCopy.disabled,true);
    await ui.context.copyHistory();
    assert.equal(ui.resultStatus.textContent,"No calculations to copy.");
    for(const value of ["2+3","4*5","1/0"]) { ui.display.value=value; ui.context.calculate(); }
    assert.equal(ui.historyCopy.disabled,false);
    await ui.context.copyHistory();
    assert.deepEqual(copied,["4*5 = 20\n2+3 = 5"]);
    assert.equal(ui.display.value,"1/0");
    assert.equal(ui.resultStatus.textContent,"Copied 2 calculations.");
    ui.context.clearHistory();
    assert.equal(ui.historyCopy.disabled,true);
});
test("a history clipboard reply cannot override a newer display action or remote history update",async()=>{
    const data=new Map();
    const storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
    let finish;
    const ui=calculator(storage,{writeText:()=>new Promise(resolve=>{finish=resolve;})});
    ui.display.value="2+3";ui.context.calculate();
    const pending=ui.context.copyHistory();
    ui.context.append("9");finish();await pending;
    assert.equal(ui.resultStatus.textContent,"");
    const later=ui.context.copyHistory();
    const other=calculator(storage);other.context.clearHistory();
    ui.historyCopy.focus();
    ui.listeners.get("storage")({key:"calculator:history:v1",storageArea:storage});
    finish();await later;
    assert.equal(ui.historyCopy.disabled,true);
    assert.equal(ui.focused(),ui.display);
    assert.equal(ui.resultStatus.textContent,"");
});

test("history clipboard failures report an error without mutating any saved calculations",async()=>{
    const ui=calculator(null,{writeText:async()=>{throw new Error("unavailable");}});
    ui.display.value="2+2";ui.context.calculate();
    await ui.context.copyHistory();
    assert.equal(ui.resultStatus.textContent,"Clipboard unavailable. History was not copied.");
    assert.equal(ui.history.nodes.length,1);
    assert.equal(ui.display.value,"4");
});

test("paste replaces a selected range without losing other operands", () => {
    const ui=calculator();
    ui.display.setSelectionRange=(start,end)=>{ui.display.selectionStart=start;ui.display.selectionEnd=end;};
    ui.display.value="12+345*2";
    ui.display.setSelectionRange(3,6);
    ui.listeners.get("paste")({target:ui.display,clipboardData:{getData:()=>"(9 − 2)"},preventDefault(){}});
    assert.equal(ui.display.value,"12+(9-2)*2");
    assert.equal(ui.display.selectionStart,8);
    ui.context.calculate();
    assert.equal(ui.display.value,"26");
});
test("oversized selection paste leaves the original draft intact",()=>{
    const ui=calculator();
    ui.display.value="1".repeat(1000);
    ui.display.selectionStart=499;ui.display.selectionEnd=500;
    ui.listeners.get("paste")({target:ui.display,clipboardData:{getData:()=>"22"},preventDefault(){}});
    assert.equal(ui.display.value,"1".repeat(1000));
    assert.match(ui.resultStatus.textContent,/too long/);
});

test("failed history storage is visibly reported even after a successful calculation",()=>{
    const ui=calculator({getItem(){throw Error("disabled");}});
    assert.match(ui.historyStatus.textContent,/this tab only/);
    ui.display.value="6*7";ui.context.calculate();
    assert.equal(ui.resultStatus.textContent,"Result: 42");
    assert.match(ui.historyStatus.textContent,/this tab only/);
    assert.equal(ui.history.nodes.length,1);
});
test("history write failure reports unsaved history and healthy storage stays quiet",()=>{
    const broken=calculator({getItem:()=>null,setItem(){throw Error("quota");}});
    broken.display.value="4+5";broken.context.calculate();
    assert.match(broken.historyStatus.textContent,/this tab only/);
    const healthy=calculator({getItem:()=>null,setItem(){}});
    healthy.display.value="4+5";healthy.context.calculate();
    assert.equal(healthy.historyStatus.textContent,"");
});


test("keyboard accepts printed math operator characters and leaves intercepted shortcuts alone", () => {
    const ui = calculator();
    const key = (key, options={}) => { let prevented=false; ui.listeners.get("keydown")({ key, target:ui.display, preventDefault(){prevented=true;}, ...options }); return prevented; };
    for(const token of ["8","×","3","÷","2","−","1"]) assert.equal(key(token),true);
    assert.equal(ui.display.value,"8*3/2-1");
    assert.equal(key("9",{defaultPrevented:true}),false);
    assert.equal(key("Enter"),true);
    assert.equal(ui.display.value,"11");
});

test("a history result can be reused directly for chaining without recalculating", () => {
    const ui = calculator();
    ui.display.value = "3+5";
    ui.context.calculate();
    ui.display.value = "2*7";
    ui.context.calculate();
    ui.history.nodes[1].nodes[2].click();
    assert.equal(ui.display.value, "8");
    assert.equal(ui.resultStatus.textContent, "Result restored: 8");
    assert.equal(ui.focused(), ui.display);
    assert.equal(ui.history.nodes.length, 2);
    ui.context.append("*");
    ui.context.append("3");
    ui.context.calculate();
    assert.equal(ui.display.value, "24");
    ui.history.nodes[1].nodes[2].click();
    ui.context.append("2");
    assert.equal(ui.display.value, "2");
});

test("display undo restores edits, result mode and selection, without undoing saved calculations", () => {
    const ui = calculator();
    ui.display.setSelectionRange = (start,end) => { ui.display.selectionStart=start; ui.display.selectionEnd=end; };
    ui.display.value = "2+3";
    ui.display.setSelectionRange(1,2);
    ui.context.calculate();
    assert.equal(ui.display.value,"5");
    ui.context.append("4");
    assert.equal(ui.display.value,"4");
    ui.context.undoDisplay();
    assert.equal(ui.display.value,"5");
    ui.context.append("*");
    assert.equal(ui.display.value,"5*");
    ui.context.undoDisplay();
    ui.context.undoDisplay();
    assert.equal(ui.display.value,"2+3");
    assert.equal(ui.display.selectionStart,1);
    assert.equal(ui.display.selectionEnd,2);
    assert.equal(ui.history.nodes.length,1);
    assert.equal(ui.focused(),ui.display);
});
test("undo works for paste, clear, recall and bounded display edits",()=>{
    const ui=calculator();
    ui.display.value="6+1";ui.context.changeMemory(1);
    ui.context.clearDisplay();ui.context.recallMemory();
    assert.equal(ui.display.value,"7");
    ui.context.undoDisplay();assert.equal(ui.display.value,"");
    ui.context.undoDisplay();assert.equal(ui.display.value,"6+1");
    ui.listeners.get("paste")({target:ui.display,clipboardData:{getData:()=>"2*5"},preventDefault(){}});
    ui.context.undoDisplay();assert.equal(ui.display.value,"6+1");
    for(let i=0;i<22;i++)ui.context.append("1");
    for(let i=0;i<21;i++)ui.context.undoDisplay();
    assert.equal(ui.display.value,"6+111");
    assert.equal(ui.resultStatus.textContent,"No display changes to undo.");
});
test("undo and redo keyboard shortcuts apply only on the display",()=>{
    const ui=calculator();
    ui.context.append("7");ui.context.append("8");
    const press=(fields)=>{let prevented=false;ui.listeners.get("keydown")({key:"z",target:ui.display,preventDefault(){prevented=true;},...fields});return prevented;};
    assert.equal(press({metaKey:true,shiftKey:true}),true);
    assert.equal(ui.display.value,"78");
    assert.equal(press({ctrlKey:true,target:{tagName:"BUTTON"}}),false);
    assert.equal(press({ctrlKey:true}),true);assert.equal(ui.display.value,"7");
    assert.equal(press({metaKey:true}),true);assert.equal(ui.display.value,"");
    assert.equal(press({ctrlKey:true,shiftKey:true}),true);assert.equal(ui.display.value,"7");
    assert.equal(press({metaKey:true,shiftKey:true}),true);assert.equal(ui.display.value,"78");
});


test("redo restores display result mode and selection without repeating history or memory mutations", () => {
    const ui=calculator();
    ui.display.setSelectionRange = (start,end) => { ui.display.selectionStart=start; ui.display.selectionEnd=end; };
    ui.display.value="4+5";
    ui.context.changeMemory(1);
    ui.context.calculate();
    ui.display.setSelectionRange(0,1);
    ui.context.append("7");
    ui.display.setSelectionRange(1,1);
    ui.context.undoDisplay();
    assert.equal(ui.display.value,"9");
    assert.equal(ui.display.selectionStart,0);
    ui.context.redoDisplay();
    assert.equal(ui.display.value,"7");
    assert.equal(ui.display.selectionStart,1);
    assert.equal(ui.resultStatus.textContent,"Display change redone.");
    ui.context.undoDisplay();
    ui.context.append("*");
    assert.equal(ui.display.value,"9*");
    ui.context.redoDisplay();
    assert.equal(ui.display.value,"9*");
    assert.equal(ui.resultStatus.textContent,"No display changes to redo.");
    assert.equal(ui.history.nodes.length,1);
    ui.context.recallMemory();
    assert.equal(ui.display.value,"9");
});

test("Ctrl+Y redoes display edits and non-edits preserve the remaining redo stack",()=>{
    const ui=calculator();
    ui.context.append("1"); ui.context.append("2"); ui.context.append("3");
    ui.context.undoDisplay();ui.context.undoDisplay();
    ui.context.changeMemory(1);
    let prevented=false;
    ui.listeners.get("keydown")({key:"y",target:ui.display,ctrlKey:true,preventDefault(){prevented=true;}});
    assert.equal(prevented,true);assert.equal(ui.display.value,"12");
    ui.context.redoDisplay();assert.equal(ui.display.value,"123");
    ui.context.redoDisplay();assert.equal(ui.resultStatus.textContent,"No display changes to redo.");
});


test("keeps the stored memory visible throughout unrelated display and history actions", () => {
    const { context, display, memoryValue } = calculator();
    assert.equal(memoryValue.textContent, "Memory: 0");
    display.value = "7*3";
    context.changeMemory(1);
    assert.equal(memoryValue.textContent, "Memory: 21");
    context.clearDisplay();
    context.append("5");
    assert.equal(memoryValue.textContent, "Memory: 21");
    context.changeMemory(-1);
    assert.equal(memoryValue.textContent, "Memory: 16");
    display.value = "2/0";
    context.changeMemory(1);
    assert.equal(memoryValue.textContent, "Memory: 16");
    context.clearHistory();
    context.undoDisplay();
    context.recallMemory();
    assert.equal(display.value, "16");
    assert.equal(memoryValue.textContent, "Memory: 16");
    context.clearMemory();
    assert.equal(display.value, "16");
    assert.equal(memoryValue.textContent, "Memory: 0");
});
