import assert from "assert";
import {Interpreter, RuntimeErrorType} from "../Interpreter";
import {JavaCompiler} from "../antlr2ast";
import {StaticErrorType} from "../ast";
import {compileAssert} from "./utils";

describe("assert statements", () => {
    it("parses, executes, and renders Java-style assertions", () => {
        const compiler = new JavaCompiler();
        const program = compileAssert("int value = 2; assert value > 0; assert value == 2 : \"value must be 2\";");
        const code = compiler.toSourceCode(program);

        assert.equal(code, 'int value = 2;\nassert value > 0;\nassert value == 2 : "value must be 2";');
        assert.equal(compiler.compile(code).errors.length, 0);
        assert.equal(new Interpreter().runProgram(program)?.runtimeError, undefined);
    });

    it("reports failed assertions with their optional detail", () => {
        const program = compileAssert('assert false : "expected condition";');
        const result = new Interpreter().runProgram(program);

        assert.equal(result?.runtimeError?.type, RuntimeErrorType.AssertionFailed);
        assert.equal(result?.runtimeError?.message, "Assertion failed: expected condition");
    });

    it("fails even when tracing is disabled", () => {
        const interpreter = new Interpreter();
        interpreter.traceOn = false;
        const program = compileAssert("assert false;");

        assert.equal(interpreter.runProgram(program)?.runtimeError?.type, RuntimeErrorType.AssertionFailed);
    });

    it("requires a boolean condition", () => {
        const result = new JavaCompiler().compile("assert 1;");

        assert.equal(result.errors[0].type, StaticErrorType.TypeMismatch);
    });
});
