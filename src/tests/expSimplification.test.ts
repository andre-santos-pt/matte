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
});
