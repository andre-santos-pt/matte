import {Interpreter} from '../Interpreter';
import assert from "assert";
import {
    ExtensionProcedure,
    ExtensionType,
    PrimitiveType,
    Program
} from "../ast";
import {assertCompileCall, assertCompile, assertCompileRun} from "./utils";
import {JavaCompiler} from "../antlr2ast";
import {last} from "../utils";

describe('Matte Interpreter Test Extensions', () => {
    describe('static', () => {

        it('println to console', () => {
            const compiler = new JavaCompiler()
            compiler.addExtensionProcedure(new ExtensionProcedure("println", undefined, [PrimitiveType.ANY], PrimitiveType.VOID, args => {
                    console.log(args[0])
                    return {
                        evaluation: undefined,
                        materialization: undefined
                    }
                })
            )
            const program = assertCompile(`
                println("hello");
                println(1);
            `, compiler)
            const originalLog = console.log;
            const logHistory: string[] = [];

            console.log = function (...args) {
                logHistory.push(...args.map(a => a.evaluation?.toString()));
                originalLog.apply(console, args);
            };
            const interpreter = new Interpreter();
            let res = interpreter.runProgram(program);
            assert.deepStrictEqual(logHistory, ["hello","1"])
        })


        it('list', () => {
            const compiler = new JavaCompiler()
            compiler.addExtensionType(new ExtensionType("List", new ExtensionProcedure("$init", "List", [], PrimitiveType.VOID, args => {
                    return {
                        evaluation: [],
                        materialization: undefined
                    }
                }),
                new ExtensionProcedure("add", "List", [PrimitiveType.ANY], PrimitiveType.VOID, args => {
                    args[0].evaluation.push(args[1].evaluation)
                    return {evaluation: undefined, materialization: undefined}
                }),
                new ExtensionProcedure("length", "List", [], PrimitiveType.INT, args => {
                    return {
                        evaluation: args[0].evaluation.length,
                        materialization: undefined
                    }
                }))
            )
            const program = assertCompile(`
                int listLen() {
                    List list = new List();
                    list.add(3);
                    list.add(4);
                    int len = list.length();
                    return len;
                }
            `, compiler)
            const interpreter = new Interpreter();
            let res = interpreter.runProgram(program, assertCompileCall(program,"listLen()"));
            assert.equal(res?.result.evaluation, 2);
        })

        it('Math methods', () => {
            const source = `
                int integerMath() {
                    int min = Math.min(3, 5);
                    int max = Math.max(-2, 4);
                    int absolute = Math.abs(-6);
                    int rounded = Math.round(2.6);
                    return min + max + absolute + rounded;
                }

                double doubleMath() {
                    double min = Math.min(3.5, 5.2);
                    double max = Math.max(-2.2, 4.1);
                    double root = Math.sqrt(9);
                    double absolute = Math.abs(-6.5);
                    double floored = Math.floor(-6.5);
                    double powered = Math.pow(2, 3);
                    return min + max + root + absolute + floored + powered;
                }
            `
            const program = assertCompile(source)
            const interpreter = new Interpreter()
            const integerResult = interpreter.runProgram(program, assertCompileCall(program, "integerMath()"))
            const doubleResult = interpreter.runProgram(program, assertCompileCall(program, "doubleMath()"))
            const negativeRound = interpreter.runProgram(program, assertCompileCall(program, "Math.round(-1.5)"))
            const randomSpy = jest.spyOn(Math, "random").mockReturnValue(0.25)
            const randomResult = interpreter.runProgram(program, assertCompileCall(program, "Math.random()"))
            randomSpy.mockRestore()

            assert.equal(integerResult?.result.evaluation, 16)
            assert.equal(doubleResult?.result.evaluation, 18.1)
            assert.equal(negativeRound?.result.evaluation, -1)
            assert.equal(randomResult?.result.evaluation, 0.25)
        })


        it('int list include', () => {
            const extList = `
                class IntList {
                    int[] elements = new int[10];
                    int next = 0;
                    
                    void add(int e) {
                        elements[next] = e;
                        next++;
                    }
                    
                    int length() {
                        return next;
                    }
                }
            `
            const compiler = new JavaCompiler()
            compiler.include(extList)
            compiler.include(`
                boolean isEmpty(IntList list) {
                    return list.length() == 0;
                }
            `)
            const src = `
                int listLen() {
                    IntList list = new IntList();
                    if(isEmpty(list)) {
                        list.add(3);
                        list.add(4);
                    }
                    int len = list.length();
                    return len;
                }
            `
            const program = assertCompile(src, compiler)
            const interpreter = new Interpreter();
            let res = interpreter.runProgram(program, assertCompileCall(program,"listLen()"));
            assert.equal(res?.result.evaluation, 2);
        })

        it('parseInt/Double', () => {
            const src = `
                int a = Integer.parseInt("512");
                double b = Double.parseDouble("3.14");
            `
            const res = assertCompileRun(src)
            assert.equal(last(res?.trace?.children!).stack.variables.get("a")?.evaluation, 512)
            assert.equal(last(res?.trace?.children!).stack.variables.get("b")?.evaluation, 3.14)
        })
    })
})
