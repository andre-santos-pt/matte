import {compileAssert} from "./utils";
import {JavaCompiler} from "../antlr2ast";


describe("getJavaCode", () => {
    const compiler = new JavaCompiler()

    it("renders a program block as a script without a wrapper", () => {
        const program = compileAssert("int count = 1; count = count + 2;")
        expect(compiler.toSourceCode(program)).toBe("int count = 1;\ncount = count + 2;")
        expect(compiler.toSourceCode(compiler.compile(compiler.toSourceCode(program)).program!)).toBe(compiler.toSourceCode(program))
    });

    it("renders declarations and procedures for a non-script program", () => {
        const program = compileAssert("int twice(int value) { return value * 2; }")

        expect(compiler.toSourceCode(program)).toBe(
            "int twice(int value) {\n    return value * 2;\n}"
        )
    });

    it("renders casts around method calls", () => {
        const code = compiler.toSourceCode(compileAssert("int value = (int) Math.round(2.6);"))

        expect(code).toBe("int value = (int) Math.round(2.6);")
    });

    it("renders numeric casts", () => {
        const code = compiler.toSourceCode(compileAssert("int value = (int) 3.9; double other = (double) value;"))

        expect(code).toBe("int value = (int) 3.9;\ndouble other = (double) value;")
        expect(compiler.toSourceCode(compileAssert(code))).toBe(code)
    });

    it("renders class and record declarations with their instance methods", () => {
        const program = compileAssert(`
            class Box {
                int value;
                int get() { return value; }
            }
            record Point(int x, int y) {
                int sum() { return x + y; }
            }
        `)
        const code = compiler.toSourceCode(program)

        expect(code).toContain("class Box {")
        expect(code).toContain("record Point(int x, int y) {")
        expect(compiler.toSourceCode(compileAssert(code))).toBe(code)
    });
});
