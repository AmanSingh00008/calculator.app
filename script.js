const display = document.getElementById("display");
const resultStatus = document.getElementById("result-status");
const memoryValue = document.getElementById("memory-value");

let showingResult = false;
let copySequence = 0;
let memory = 0;

function renderMemory() {
    memoryValue.textContent = "Memory: " + memory;
}
renderMemory();
// Display-only undo stays local to this tab and never rewrites saved history or memory.
const DISPLAY_UNDO_LIMIT = 20;
const displayUndo = [];
const displayRedo = [];

function currentDisplay() {
    const [start, end] = editRange(true);
    return { value: display.value, result: showingResult, start, end };
}

function pushDisplay(stack) {
    stack.push(currentDisplay());
    if (stack.length > DISPLAY_UNDO_LIMIT) stack.shift();
}

function setDisplay(next, result) {
    if (display.value !== next || showingResult !== result) {
        pushDisplay(displayUndo);
        displayRedo.length = 0;
    }
    display.value = next;
    showingResult = result;
}

function restoreDisplay(from, to, action) {
    copySequence++;
    const previous = from.pop();
    if (!previous) {
        resultStatus.textContent = "No display changes to " + action + ".";
        display.focus();
        return;
    }
    pushDisplay(to);
    display.value = previous.value;
    showingResult = previous.result;
    display.setSelectionRange?.(previous.start, previous.end);
    resultStatus.textContent = action === "undo" ? "Display change undone." : "Display change redone.";
    display.focus();
}

function undoDisplay() {
    restoreDisplay(displayUndo, displayRedo, "undo");
}

function redoDisplay() {
    restoreDisplay(displayRedo, displayUndo, "redo");
}
const HISTORY_LIMIT = 8;
const MAX_EXPRESSION_LENGTH = 1000;
const historyKey = "calculator:history:v1";
const savedHistory = readHistory();
let recent = savedHistory ?? [];
let persistenceFailed = savedHistory === null;
const historyStatus = document.getElementById("history-status");

function indicatePersistenceFailure() {
    persistenceFailed = true;
    historyStatus.textContent = "Saved history is unavailable. New calculations stay in this tab only.";
}
if (persistenceFailed) indicatePersistenceFailure();

function readHistory() {
    try {
        const raw = localStorage.getItem(historyKey);
        if (raw == null) return [];
        const saved = JSON.parse(raw);
        if (!Array.isArray(saved)) return null;
        const seen = new Set();
        return saved.filter((entry) => {
            if (!entry || typeof entry.expression !== "string" || typeof entry.result !== "string" ||
                entry.expression.length > MAX_EXPRESSION_LENGTH) return false;
            try {
                if (seen.has(entry.expression) || String(evaluateExpression(entry.expression)) !== entry.result ||
                    entry.expression === entry.result) return false;
                seen.add(entry.expression);
                return true;
            } catch {
                return false;
            }
        }).slice(0, HISTORY_LIMIT);
    } catch {
        return null;
    }
}

// Re-read shared storage before each change so a stale tab cannot silently
// undo a completed calculation or removal in another tab. This is best effort:
// browser storage does not provide atomic read-modify-write transactions.
function refreshHistory() {
    if (persistenceFailed) return false;
    const saved = readHistory();
    if (saved === null) {
        indicatePersistenceFailure();
        return false;
    }
    if (JSON.stringify(saved) !== JSON.stringify(recent)) {
        recent = saved;
        return true;
    }
    return false;
}

function writeHistory() {
    if (persistenceFailed) return;
    try {
        localStorage.setItem(historyKey, JSON.stringify(recent));
    } catch {
        // Keep unsaved in-memory changes; never overwrite another tab later.
        indicatePersistenceFailure();
    }
}
const historyList = document.getElementById("history");
const historyClear = document.getElementById("clear-history");
const historyCopy = document.getElementById("copy-history");
renderHistory();
window.addEventListener("storage", event => {
    // A null key signals localStorage.clear(). Ignore sessionStorage events.
    if ((event.key === historyKey || event.key === null) && event.storageArea === localStorage) {
        if (refreshHistory()) {
            copySequence++;
            const hadFocus = historyList.contains(document.activeElement) ||
                (!recent.length && [historyClear, historyCopy].includes(document.activeElement));
            renderHistory();
            if (hadFocus) display.focus();
        }
    }
});

function renderHistory() {
    historyList.replaceChildren();
    historyClear.disabled = !recent.length;
    historyCopy.disabled = !recent.length;
    for (const { expression, result } of recent) {
        const item = document.createElement("li");
        const reuse = document.createElement("button");
        reuse.type = "button";
        reuse.className = "history-action";
        reuse.textContent = expression + " = " + result;
        reuse.setAttribute("aria-label", "Reuse expression " + expression);
        reuse.addEventListener("click", () => {
            copySequence++;
            setDisplay(expression, false);
            resultStatus.textContent = "Expression restored: " + expression;
            display.focus();
        });
        item.append(reuse);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Remove";
        remove.setAttribute("aria-label", "Remove calculation " + expression);
        remove.addEventListener("click", () => {
            copySequence++;
            const changed = refreshHistory();
            const index = recent.findIndex(entry => entry.expression === expression);
            if (index === -1) {
                if (changed) renderHistory();
                display.focus();
                resultStatus.textContent = "Calculation already removed.";
                return;
            }
            recent.splice(index, 1);
            writeHistory();
            renderHistory();
            const nextItem = historyList.children[Math.min(index, recent.length - 1)];
            if (nextItem) nextItem.children[1].focus();
            else display.focus();
            resultStatus.textContent = "Calculation removed.";
        });
        item.append(remove);
        const useResult = document.createElement("button");
        useResult.type = "button";
        useResult.className = "history-action";
        useResult.textContent = "Use result";
        useResult.setAttribute("aria-label", "Use result " + result + " from " + expression);
        useResult.addEventListener("click", () => {
            copySequence++;
            setDisplay(result, true);
            display.setSelectionRange?.(result.length, result.length);
            resultStatus.textContent = "Result restored: " + result;
            display.focus();
        });
        item.append(useResult);
        historyList.append(item);
    }
}

async function copyHistory() {
    const sequence = ++copySequence;
    if (refreshHistory()) renderHistory();
    if (!recent.length) {
        resultStatus.textContent = "No calculations to copy.";
        return;
    }
    const snapshot = recent.map(({expression, result}) => expression + " = " + result).join("\n");
    const count = recent.length;
    try {
        await navigator.clipboard.writeText(snapshot);
        // A newer edit, copy or history action owns the announcement.
        if (sequence === copySequence) resultStatus.textContent = "Copied " + count + (count === 1 ? " calculation." : " calculations.");
    } catch {
        if (sequence === copySequence) resultStatus.textContent = "Clipboard unavailable. History was not copied.";
    }
}

function clearHistory() {
    refreshHistory();
    copySequence++;
    recent.length = 0;
    writeHistory();
    renderHistory();
    display.focus();
    resultStatus.textContent = "Calculation history cleared.";
}

function recordCalculation(expression, result) {
    const changed = refreshHistory();
    if (expression === result || recent[0]?.expression === expression) {
        if (changed) renderHistory();
        return;
    }
    const previous = recent.findIndex(entry => entry.expression === expression);
    if (previous !== -1) recent.splice(previous, 1);
    recent.unshift({ expression, result });
    recent.length = Math.min(recent.length, HISTORY_LIMIT);
    writeHistory();
    renderHistory();
}

function editRange(atCaret) {
    const length = display.value.length;
    if (atCaret && Number.isInteger(display.selectionStart) && Number.isInteger(display.selectionEnd)) {
        return [display.selectionStart, display.selectionEnd];
    }
    return [length, length];
}

function append(value, atCaret = false) {
    copySequence++;
    let [start, end] = editRange(atCaret);
    const hasSelection = start < end;
    const fresh = (showingResult && !hasSelection && /^[0-9.(]$/.test(value)) || display.value === "Error";
    if (fresh) [start, end] = [0, display.value.length];
    else if (showingResult && !hasSelection) [start, end] = [display.value.length, display.value.length];
    const next = display.value.slice(0, start) + value + display.value.slice(end);
    if (next.length > MAX_EXPRESSION_LENGTH) {
        resultStatus.textContent = "Expression is too long.";
        return;
    }
    setDisplay(next, false);
    if (atCaret) display.setSelectionRange?.(start + value.length, start + value.length);
    resultStatus.textContent = "";
}

function pasteExpression(event) {
    if (event.target !== display) return;
    const raw = event.clipboardData?.getData("text/plain") ?? "";
    event.preventDefault();
    copySequence++;
    // Accept common calculator notation; reject unrelated clipboard text.
    const value = raw.trim().replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
    if (!value || value.length > MAX_EXPRESSION_LENGTH || !/^[0-9.eE+*/%^()\-\s]+$/.test(value)) {
        resultStatus.textContent = "Clipboard does not contain a valid expression.";
        return;
    }
    const normalized = value.replace(/\s+/g, "");
    // Reject whitespace between two numeric fragments instead of silently joining them.
    if (/[0-9.eE]\s+[0-9.eE]/.test(value)) {
        resultStatus.textContent = "Clipboard does not contain a valid expression.";
        return;
    }
    // A selected range is explicitly being replaced; a collapsed caret retains
    // the existing full-expression paste behavior.
    const [start, end] = editRange(true);
    const replacement = start < end && display.value !== "Error"
        ? display.value.slice(0, start) + normalized + display.value.slice(end)
        : normalized;
    if (replacement.length > MAX_EXPRESSION_LENGTH) {
        resultStatus.textContent = "Expression is too long.";
        return;
    }
    setDisplay(replacement, false);
    const caret = start < end ? start + normalized.length : normalized.length;
    display.setSelectionRange?.(Math.min(caret, replacement.length), Math.min(caret, replacement.length));
    resultStatus.textContent = "Expression pasted.";
}
document.addEventListener("paste", pasteExpression);

async function copyDisplay() {
    const sequence = ++copySequence;
    if (!display.value || display.value === "Error") {
        resultStatus.textContent = "Nothing to copy.";
        return;
    }
    const value = display.value;
    try {
        await navigator.clipboard.writeText(value);
        if (sequence === copySequence && display.value === value) resultStatus.textContent = "Copied: " + value;
    } catch {
        if (sequence === copySequence && display.value === value) resultStatus.textContent = "Clipboard unavailable. Select and copy the display manually.";
    }
}

function clearDisplay() {
    copySequence++;
    setDisplay("", false);
    resultStatus.textContent = "";
}

function del(atCaret = false, forward = false) {
    copySequence++;
    let [start, end] = editRange(atCaret);
    if (display.value === "Error") [start, end] = [0, display.value.length];
    else if (start === end) {
        if (forward) end = Math.min(display.value.length, end + 1);
        else start = Math.max(0, start - 1);
    }
    setDisplay(display.value.slice(0, start) + display.value.slice(end), false);
    if (atCaret) display.setSelectionRange?.(start, start);
    resultStatus.textContent = "";
}

function evaluateExpression(expression) {
    if (expression.length > MAX_EXPRESSION_LENGTH) throw new Error("Expression is too long");
    let index = 0;
    const operations = {
        "+": (a, b) => a + b,
        "-": (a, b) => a - b,
        "*": (a, b) => a * b,
        "/": (a, b) => a / b,
        "%": (a, b) => a % b,
    };

    function number() {
        if (expression[index] === "(") {
            index++;
            const value = sum();
            if (expression[index++] !== ")") throw new Error("Expected a closing parenthesis");
            return value;
        }
        const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(expression.slice(index));
        if (!match) throw new Error("Expected a number");
        index += match[0].length;
        const value = Number(match[0]);
        if (!Number.isFinite(value)) throw new Error("Operand is not finite");
        return value;
    }

    function unary() {
        let sign = 1;
        while (expression[index] === "-" || expression[index] === "+") {
            if (expression[index++] === "-") sign *= -1;
        }
        let value = number();
        if (expression[index] === "^") {
            index++;
            value = value ** unary();
        }
        if (!Number.isFinite(value)) throw new Error("Operand is not finite");
        return sign * value;
    }

    function combine(readOperand, operators) {
        let value = readOperand();
        while (index < expression.length && operators.includes(expression[index])) {
            const operator = expression[index++];
            value = operations[operator](value, readOperand());
        }
        if (!Number.isFinite(value)) throw new Error("Result is not finite");
        return value;
    }

    const sum = () => combine(() => combine(unary, "*/%"), "+-");
    const result = sum();
    if (index !== expression.length) throw new Error("Unexpected input");
    return result;
}

function changeMemory(direction) {
    copySequence++;
    try {
        if (!display.value) throw new Error("Empty display");
        const next = memory + direction * evaluateExpression(display.value);
        if (!Number.isFinite(next)) throw new Error("Non-finite memory");
        memory = next;
        renderMemory();
        resultStatus.textContent = "Memory: " + memory;
    } catch {
        resultStatus.textContent = "Memory unchanged: check the expression.";
    }
}

function recallMemory() {
    copySequence++;
    setDisplay(String(memory), true);
    resultStatus.textContent = "Memory recalled: " + memory;
}

function clearMemory() {
    copySequence++;
    memory = 0;
    renderMemory();
    resultStatus.textContent = "Memory cleared.";
}

function calculate() {
    if (!display.value) return;
    copySequence++;
    try {
        const expression = display.value;
        setDisplay(String(evaluateExpression(expression)), true);
        recordCalculation(expression, display.value);
        resultStatus.textContent = "Result: " + display.value;
    } catch {
        // Keep the expression so a typo can be corrected with DEL or by appending.
        setDisplay(display.value, false);
        resultStatus.textContent = "Error: check the expression. Edit or clear it.";
    }
}

document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.altKey || event.isComposing) return;
    const { key } = event;
    if ((event.ctrlKey || event.metaKey) && event.target === display) {
        const shortcut = key.toLowerCase();
        if (shortcut === "z") {
            if (event.shiftKey) redoDisplay();
            else undoDisplay();
            event.preventDefault();
            return;
        }
        if (event.ctrlKey && !event.metaKey && !event.shiftKey && shortcut === "y") {
            redoDisplay();
            event.preventDefault();
            return;
        }
    }
    if (event.ctrlKey || event.metaKey) return;
    // Let Enter activate a focused button instead of overriding its native behavior.
    if (key === "Enter" && event.target?.tagName === "BUTTON") return;

    const atCaret = event.target === display;
    if (/^[0-9.+*/%^()\-]$/.test(key)) append(key, atCaret);
    else if (["×", "÷", "−"].includes(key)) append({ "×": "*", "÷": "/", "−": "-" }[key], atCaret);
    else if (key.toLowerCase() === "e") append("e", atCaret);
    else if (key === "=" || key === "Enter") calculate();
    else if (key === "Backspace") del(atCaret);
    else if (key === "Delete" && atCaret) del(true, true);
    else if (key === "Escape" || key.toLowerCase() === "c") clearDisplay();
    else return;
    event.preventDefault();
    // After a calculator shortcut, subsequent Enter should calculate rather than
    // activate the unrelated button that happened to have keyboard focus.
    if (event.target?.tagName === "BUTTON") display.focus();
});
