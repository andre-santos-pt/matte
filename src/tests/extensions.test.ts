import {ExtensionProcedure, Interpreter,} from '../Interpreter';
import assert from "assert";
import {PrimitiveType, Program} from "../ast";
import {assertCompileCall, compileAssert} from "./utils";
import {JavaCompiler} from "../antlr2ast";

describe('Matte Interpreter Test Extensions', () => {
    describe('static', () => {
        it('println to console', () => {
            const originalLog = console.log;
            const logHistory: string[] = [];

            const compiler = new JavaCompiler();
            compiler.addExtensionProcedure(new ExtensionProcedure("println", args => {
                console.log(args[0])
                return {
                    evaluation: undefined,
                    materialization: undefined
                }}, PrimitiveType.VOID))
            const compilation = compileAssert(`
                println(3);
                println(1);
                //println("!!");
            `, compiler)
            console.log = function (...args) {
                logHistory.push(...args.map(a => a.evaluation.toString()));
                originalLog.apply(console, args);
            };

            const interpreter = new Interpreter();
            interpreter.runProgram(compilation)
            assert.deepStrictEqual(logHistory, ["3","1","!!"])
        })

        it('list', () => {
            const program = compileAssert(`
                int listLen() {
                    List list = new List();
                    list.add(3);
                    list.add(4);
                    int len = list.length();
                    return len;
                }
            `)
            const interpreter = new Interpreter();
            interpreter.addExtensionType("List", new ExtensionProcedure("$init", args => {
                return {
                    evaluation: [],
                    materialization: undefined
                }
            },PrimitiveType.VOID),
                new ExtensionProcedure("add", args => {
                    args[0].evaluation.push(args[1].evaluation)
                    return { evaluation: undefined, materialization: undefined }
                }, PrimitiveType.VOID),
                new ExtensionProcedure("length", args => {
                    return {evaluation: args[0].evaluation.length, materialization: undefined}
                }, PrimitiveType.INT))

            let res = interpreter.runProgram(program, assertCompileCall(program,"listLen()"));
            assert.equal(res.result.evaluation, 2);
        })

        it('new extension API procedures', () => {
            const compiler = new JavaCompiler()
            compiler.addExtensionProcedure(new ExtensionProcedure("println", args => {
                    console.log(args[0])
                    return {
                        evaluation: undefined,
                        materialization: undefined
                    }}, PrimitiveType.VOID))

            const program = compileAssert(`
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

        // it('new extension API types', () => {
        //     const compiler = new JavaCompiler()
        //     compiler.addExtensionType(
        //         "List", new ExtensionProcedure(args => {
        //             return {
        //                 evaluation: [],
        //                 materialization: undefined
        //             }
        //         },undefined,undefined),
        //         new ExtensionProcedure(args => {
        //             args[0].evaluation.push(args[1].evaluation)
        //             return { evaluation: undefined, materialization: undefined }
        //         }, PrimitiveType.VOID, "add"),
        //         new ExtensionProcedure(args => {
        //             return {evaluation: args[0].evaluation.length, materialization: undefined}
        //         }, PrimitiveType.INT, "length")
        //     )
        //
        //     const program = compileAssert(`
        //         int listLen() {
        //             List list = new List();
        //             list.add(3);
        //             list.add(4);
        //             int len = list.length();
        //             return len;
        //         }
        //     `)
        //     const interpreter = new Interpreter();
        //     let res = interpreter.runProgram(program, assertCompileCall(program,"listLen()"));
        //     assert.equal(res.result.evaluation, 2);
        // })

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

            const program = compiler.compile(src).program as Program
            const interpreter = new Interpreter();
            let res = interpreter.runProgram(program, assertCompileCall(program,"listLen()"));
            assert.equal(res.result.evaluation, 2);
        })
    })
})
