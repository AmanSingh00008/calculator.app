const display = document.getElementById("display");
const resultStatus = document.getElementById("result-status");

let showingResult = false;
const recent = [];
const historyList = document.getElementById("history");
const HISTORY_LIMIT = 8;

function renderHistory() {
    historyList.replaceChildren();
    for (const { expression, result } of recent) {
        const item = document.createElement("li");
        item.textContent = expression + " = " + result;
        historyList.append(item);
    }
}

function recordCalculation(expression, result) {
    if (expression === result || recent[0]?.expression === expression) return;
    recent.unshift({ expression, result });
    recent.length = Math.min(recent.length, HISTORY_LIMIT);
    renderHistory();
}

function append(value) {
    if (showingResult && /^[0-9.(]$/.test(value)) display.value = "";
    showingResult = false;
    display.value = (display.value === "Error" ? "" : display.value) + value;
}

function clearDisplay() {
    showingResult = false;
    display.value = "";
    resultStatus.textContent = "";
}

function del() {
    showingResult = false;
    display.value = display.value === "Error" ? "" : display.value.slice(0, -1);
}

function evaluateExpression(expression) {
    if (expression.length > 1000) throw new Error("Expression is too long");
    let index = 0;
    const operations = {
        "+": (a, b) => a + b,
        "-": (a, b) => a - b,
        "*": (a, b) => a * b,
        "/": (a, b) => a / b,
        "%": (a, b) => a % b,
    };

    function number() {
        let sign = 1;
        if (expression[index] === "-" || expression[index] === "+") {
            sign = expression[index++] === "-" ? -1 : 1;
        }
        if (expression[index] === "(") {
            index++;
            const value = sum();
            if (expression[index++] !== ")") throw new Error("Expected a closing parenthesis");
            return sign * value;
        }
        const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(expression.slice(index));
        if (!match) throw new Error("Expected a number");
        index += match[0].length;
        return sign * Number(match[0]);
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

    const sum = () => combine(() => combine(number, "*/%"), "+-");
    const result = sum();
    if (index !== expression.length) throw new Error("Unexpected input");
    return result;
}

function calculate() {
    if (!display.value) return;
    try {
        const expression = display.value;
        display.value = String(evaluateExpression(expression));
        recordCalculation(expression, display.value);
        showingResult = true;
        resultStatus.textContent = "Result: " + display.value;
    } catch {
        display.value = "Error";
        resultStatus.textContent = "Error: check the expression.";
    }
}

document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const { key } = event;
    // Let Enter activate a focused button instead of overriding its native behavior.
    if (key === "Enter" && event.target?.tagName === "BUTTON") return;

    if (/^[0-9.+*/%()\-]$/.test(key)) append(key);
    else if (key === "=" || key === "Enter") calculate();
    else if (key === "Backspace") del();
    else if (key === "Escape" || key.toLowerCase() === "c") clearDisplay();
    else return;
    event.preventDefault();
});
