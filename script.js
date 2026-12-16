const display = document.getElementById("display");

function append(value) {
    display.value = (display.value === "Error" ? "" : display.value) + value;
}

function clearDisplay() {
    display.value = "";
}

function del() {
    display.value = display.value === "Error" ? "" : display.value.slice(0, -1);
}

function evaluateExpression(expression) {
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

    const result = combine(() => combine(number, "*/%"), "+-");
    if (index !== expression.length) throw new Error("Unexpected input");
    return result;
}

function calculate() {
    if (!display.value) return;
    try {
        display.value = String(evaluateExpression(display.value));
    } catch {
        display.value = "Error";
    }
}
