import {readFileSync} from "fs";
import {join} from "path";
import {Expression, Program, StaticError} from "../ast";
import {JavaCompiler} from "../antlr2ast";
import {Interpreter} from "../Interpreter";
import {lastTrace} from "../utils";
import assert from "assert";

interface PaddleTest {
    name: string | null;
    args: unknown[];
    expected: {
        type: string;
        value?: unknown;
    };
    sideEffects: unknown;
    repeat: number;
    traceVars: unknown[];
    traceCalls: unknown[];
    checkVars: {name: string; value: unknown}[];
}

interface PaddleExercise {
    id: string;
    type: "JSCRIPT" | "JFUNCTION" | "JCLASS";
    solutions: string[];
    tests: PaddleTest[];
    include?: string[];
    importExercises?: unknown[];
}

interface PaddleModule {
    title: string;
    exercises: PaddleExercise[];
}

interface PaddleTestCase {
    moduleTitle: string;
    exercise: PaddleExercise;
    test: PaddleTest;
}

function getTestCallName(exercise: PaddleExercise, test: PaddleTest, program: Program): string | null {
    if (test.name)
        return test.name;
    if (exercise.type === "JFUNCTION")
        return program.procedures.find(procedure => !procedure.foreignCode)?.name ?? null;
    return null;
}

const modules = JSON.parse(
    readFileSync(join(__dirname, "../../paddle.modules.json"), "utf8")
) as PaddleModule[];

// modules.forEach(m => {
//     m.exercises.forEach(e => e.tests.forEach(t => {
//         for(let i = 0; i < t.args.length; i++)
//             if(typeof t.args[i] === "string")
//                 t.args[i] = (t.args[i] as string).charCodeAt(0)
//     }))
// })
const exercises = modules.flatMap(module =>
    module.exercises.map(exercise => ({moduleTitle: module.title, exercise}))
);

modules.forEach(m => console.log(m.title + " : " + m.exercises.map(e => e.id)))

function isRunnableTestCase(exercise: PaddleExercise, test: PaddleTest): boolean {
    return !!exercise.solutions[0]
        && !exercise.include?.length
        && !exercise.importExercises?.length
        && (exercise.type === "JSCRIPT"
            ? test.expected.type === "noreturn"
            : test.expected.type === "noreturn" || test.expected.type === "result")
       //&& test.sideEffects == null
       // && test.repeat === 1
       // && test.traceVars.length === 0
       // && test.traceCalls.length === 0
        && (exercise.type === "JSCRIPT" || exercise.type === "JFUNCTION" || !!test.name)
        && test.args.every(value => value === null
            || typeof value === "number"
            || typeof value === "boolean"
            || typeof value === "string"
            || Array.isArray(value));
}

const DOUBLE_ERROR_MARGIN = 1e-6;

function expectValuesToMatch(actual: unknown, expected: unknown): void {
    if (typeof actual === "number" && typeof expected === "number") {
        if (Number.isNaN(actual) && Number.isNaN(expected))
            return;
        if (Object.is(actual, expected))
            return;
        expect(Math.abs(actual - expected)).toBeLessThanOrEqual(DOUBLE_ERROR_MARGIN);
        return;
    }

    if (Array.isArray(actual) && Array.isArray(expected)) {
        expect(actual.length).toBe(expected.length);
        actual.forEach((value, index) => expectValuesToMatch(value, expected[index]));
        return;
    }

    if (actual !== null && expected !== null
        && typeof actual === "object" && typeof expected === "object") {
        const actualObject = actual as Record<string, unknown>;
        const expectedObject = expected as Record<string, unknown>;
        expect(Object.keys(actualObject).sort()).toEqual(Object.keys(expectedObject).sort());
        for (const key of Object.keys(expectedObject))
            expectValuesToMatch(actualObject[key], expectedObject[key]);
        return;
    }

    expect(actual).toEqual(expected);
}

function randomSample<T>(items: T[], size: number): T[] {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, size);
}

const candidates: PaddleTestCase[] = exercises.flatMap(({moduleTitle, exercise}) =>
    exercise.tests
        .filter(test => isRunnableTestCase(exercise, test))
        .map(test => ({moduleTitle, exercise, test}))
);
if (candidates.length < 10)
    throw new Error(`Expected at least 10 runnable test cases, found ${candidates.length}`);

const selected = randomSample(candidates, 10);
const sample = candidates.filter(c => c.exercise.id == "longestLineLength")

const totalFile = exercises.length
const total = new Set(candidates.map(c => c.exercise.id)).size

function pretty(v: any): string {
    if(Array.isArray(v))
        return "[" + v.map(e => pretty(e)).join(", ") + "]"
    else if(typeof v === "object")
        return JSON.stringify(v)
    else if (typeof v === "string")
        return "\"" + v.toString() + "\""
    else
        return v.toString()
}
describe("Paddle tests (" + total + " exercises out of " + totalFile + ")", () => {
    for (const {moduleTitle, exercise, test: paddleTest} of candidates) {
        it(`${moduleTitle} | ${exercise.id}(${paddleTest.args.map(e => pretty(e)).join(", ")})`, () => {
            const compiler = new JavaCompiler();
            const compilation = compiler.compile(exercise.solutions[0]);
            if(compilation.errors.length > 0) {
                console.error(exercise.solutions[0])
                assert.fail("failed to compile")
            }
            expect(compilation.errors).toEqual([]);
            expect(compilation.program).toBeDefined();

            const program = compilation.program!;
            const interpreter = new Interpreter();

            let call: Expression | undefined;
            if (exercise.type !== "JSCRIPT") {
                const args = paddleTest.args.map(value => {
                    if(typeof value == "string")
                        return "'" + value.charAt(0) + "'"
                    else if(Array.isArray(value) && value.length > 0 && typeof value[0] == "string")
                        return "[" + value.map(v => "'" + (v as string).charAt(0) + "'").join(", ") + "]"
                    else
                        return JSON.stringify(value)
                }).join(", ");
                const callName = getTestCallName(exercise, paddleTest, program);
                if (!callName)
                    throw new Error("No function name available for test call");
                const compiledCall = compiler.compileCall(
                    program,
                    `${callName}(${args})`
                );
                if (compiledCall instanceof StaticError) {
                    console.log(exercise.solutions[0])
                    throw new Error(`Test call failed to compile: ${compiledCall.message}`);
                }
                expect(compiledCall).toBeInstanceOf(Expression);
                call = compiledCall as Expression;
            }

            const result = interpreter.runProgram(program, call);
            expect(result).toBeDefined();
            expect(result?.runtimeError).toBeUndefined();

            if (paddleTest.expected.type === "result") {
                const expected = typeof paddleTest.expected.value  == "string" ? paddleTest.expected.value.codePointAt(0) : paddleTest.expected.value
                expectValuesToMatch(result?.result?.evaluation, expected);
            }

            if (paddleTest.checkVars.length > 0) {
                expect(result?.trace).toBeDefined();
                const finalTrace = lastTrace(result!.trace!);
                for (const expected of paddleTest.checkVars) {
                    const actual = finalTrace.stack.variables.get(expected.name);
                    expect(actual).toBeDefined();
                    expectValuesToMatch(actual?.evaluation, expected.value);
                }
            }
        });
    }
});
