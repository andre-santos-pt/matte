import {
    Interpreter,
    RuntimeErrorType
} from "../Interpreter";
import assert from "assert";
import {lastTrace} from "../utils";
import {
    CallExpression,
    Compiler, Expression, Program, StaticError, StaticErrorType
} from "../ast";
import {JavaCompiler} from "../antlr2ast";

export function unwrapEvaluations(value: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(value).map(([name, property]) => {
        if (name === "$type")
            return [name, property];
        if (!property || typeof property !== "object" || !("evaluation" in property))
            throw new TypeError(`Property "${name}" does not contain an evaluation`);
        return [name, property.evaluation];
    }));
}

export function compilationError(code: string, expected: StaticErrorType, call?: string) {
    const result = new JavaCompiler().compile(code)
    if(result.errors.length != 1) {
        console.log(result.errors)
        assert.fail("expected a single compilation error")
    }
    assert.equal(result.errors[0].type, expected);
    return result.errors[0]
}

export function runtimeError(code: string, expected: RuntimeErrorType, call?: string, interpreter = new Interpreter()) {
    const program = assertCompile(code)
    const callExp = call ? new JavaCompiler().compileCall(program, call) as CallExpression : undefined;
    const result = interpreter.runProgram(program, callExp)
    assert.equal(result?.runtimeError?.type, expected);
    if(result?.trace)
        assert.equal(lastTrace(result.trace).error?.type, expected);
}

export function script(code: string, cases: Map<string, any>): Program | undefined {
    const program = assertCompile(code)
    const interpreter = new Interpreter();
    let result = interpreter.runProgram(program);

    if(!result?.trace)
        assert.fail(`No trace`)
    if (lastTrace(result.trace)?.error)
        assert.fail(lastTrace(result.trace)?.error?.message)
    else {
        const mapToObj = (m:Map<any, any>) =>
            Object.fromEntries([...m.entries()]);

        const evaluationMap = new Map([...lastTrace(result.trace).stack.variables].map(
            ([name, variable]) => [name, variable.evaluation]
        ))
        const actual = JSON.parse(JSON.stringify(mapToObj(evaluationMap)))
        const expected = JSON.parse(JSON.stringify(mapToObj(cases)))
        try {
            assert.deepStrictEqual(actual, expected, evaluationMap.toString());
        } catch (returnObj) {
            console.table(evaluationMap);
            throw returnObj
        }
    }
    return program
}

export function cases(code: string, ...tests: [string, any][]) {
    const program = assertCompile(code)
    if(program.block)
        assert.fail("Program should not have a block, only functions")
    const interpreter = new Interpreter();
    tests.forEach(t => {
        const call = new JavaCompiler().compileCall(program, t[0]) as CallExpression
        const result = interpreter.runProgram(program, call);
        if(result?.runtimeError)
            assert.fail(`Runtime error ${result.runtimeError.message}`)
        const ev = result?.result?.evaluation && typeof result.result.evaluation === "object" &&
            !Array.isArray(result.result.evaluation) ? unwrapEvaluations(result.result.evaluation) : result?.result.evaluation;
        assert.deepStrictEqual(ev, t[1], t[0]);
    })
}

export function assertCompile(code: string, compiler: JavaCompiler = new JavaCompiler()): Program {
    const compilation = compiler.compile(code)
    if(compilation.errors.length != 0) {
        console.table(compilation.errors[0])
        assert.fail(`Compilation error: ${compilation.errors[0].message}`)
    }
    return compilation.program!
}

export function assertCompileCall(program: Program, call: string): Expression {
    const callExp = new JavaCompiler().compileCall(program, call)
    assert(callExp instanceof Expression)
    return callExp as Expression
}

export function assertCompileCallError(code: string, call: string, expectedError: StaticErrorType) {
    const program = assertCompile(code)
    const callExp = new JavaCompiler().compileCall(program, call)
    assert.ok(callExp instanceof StaticError, call)
    assert.equal(callExp.type, expectedError)
}

export function assertCompileRun(code: string, call?: string, interpreter: Interpreter = new Interpreter()) {
    const program = assertCompile(code)
    const callExp = call ? assertCompileCall(program, call) : undefined
    const res = interpreter.runProgram(program, callExp)
    assert.equal(res?.runtimeError, undefined)
    return res
}

export function assertNotCompile(code: string): StaticError[] {
    const compilation = new JavaCompiler().compile(code)
    assert(compilation.errors.length != 0)
    return compilation.errors
}

export function assertCompileError(code: string, errorType: StaticErrorType, compiler: Compiler = new JavaCompiler()) {
    const compilation = compiler.compile(code)
    assert(compilation.errors.some(e => e.type === errorType), "compilation error expected: " + errorType)
    //assert.deepEqual(compilation.errors.map(e => e.type), [errorType])
}


