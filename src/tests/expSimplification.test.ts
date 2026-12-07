import { simplifyExpression } from "../expSimplification";

describe("simplifyExpression", () => {
    it("preserves nested unary negation", () => {
        expect(simplifyExpression("-(-123)")).toBe("-(-123)");
    });

    it("simplifies redundant parentheses around a unary operand", () => {
        expect(simplifyExpression("-(123)")).toBe("-123");
    });

    it("preserves parentheses required by binary precedence", () => {
        expect(simplifyExpression("10 - (5 - 2)")).toBe("10 - (5 - 2)");
    });

    it("leaves expressions with unsupported operators unchanged", () => {
        expect(simplifyExpression("!(3 < 0)")).toBe("!(3 < 0)");
    });

    it("collapses increments only after three occurrences", () => {
        expect(simplifyExpression("n + 1 + 1 + 1")).toBe("n + 1 + ... + 1");
        expect(simplifyExpression("n + 1 + 1")).toBe("n + 1 + 1");
    });

    it("does not collapse other increments", () => {
        expect(simplifyExpression("n + 1")).toBe("n + 1");
        expect(simplifyExpression("n + 1 + 2")).toBe("n + 1 + 2");
        expect(simplifyExpression("n + 1 - 1")).toBe("n + 1 - 1");
    });

    it("collapses increments through redundant parentheses", () => {
        expect(simplifyExpression("((n + 1) + 1) + 1")).toBe("n + 1 + ... + 1");
        expect(simplifyExpression("(n + 1) + 1")).toBe("n + 1 + 1");
    });
});
