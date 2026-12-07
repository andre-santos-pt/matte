import {Interpreter} from '../Interpreter';
import assert from "assert";
import {
    ExtensionProcedure,
    ExtensionType,
    PrimitiveType,
    Program
} from "../ast";
import {assertCompileCall, compileAssert} from "./utils";
import {JavaCompiler} from "../antlr2ast";

describe('Matte Interpreter Test Extensions', () => {
    describe('static', () => {

        it('println to console', () => {
            const compiler = new JavaCompiler()
            compiler.addExtensionProcedure(new ExtensionProcedure("println", [PrimitiveType.ANY], PrimitiveType.VOID, args => {
                    console.log(args[0])
                    return {
                        evaluation: undefined,
                        materialization: undefined
                    }
                })
            )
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


        it('list', () => {
            const compiler = new JavaCompiler()
            compiler.addExtensionType(new ExtensionType("List", new ExtensionProcedure("$init", [], PrimitiveType.VOID, args => {
                    return {
                        evaluation: [],
                        materialization: undefined
                    }
                }),
                new ExtensionProcedure("add", [PrimitiveType.ANY], PrimitiveType.VOID, args => {
                    args[0].evaluation.push(args[1].evaluation)
                    return {evaluation: undefined, materialization: undefined}
                }),
                new ExtensionProcedure("length", [], PrimitiveType.INT, args => {
                    return {
                        evaluation: args[0].evaluation.length,
                        materialization: undefined
                    }
                }))
            )
            const program = compileAssert(`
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
            assert.equal(res.result.evaluation, 2);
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

            const program = compiler.compile(src).program as Program
            const interpreter = new Interpreter();
            let res = interpreter.runProgram(program, assertCompileCall(program,"listLen()"));
            assert.equal(res.result.evaluation, 2);
        })

        it('string default extensions', () => {
            const program = compileAssert(`
                char lastChar() {
                    String str = "hello";
                    str = str.concat(" world");
                    String sub = str.substring(0, 5);
                    int len = sub.length();
                    char ch = sub.charAt(len - 1);
                    return ch;
                }
            `)
            const interpreter = new Interpreter();
            let res = interpreter.runProgram(program, assertCompileCall(program,"lastChar()"));
            assert.equal(res.result.evaluation, "o".charCodeAt(0));
        })

        it('string extension', () => {
            const compiler = new JavaCompiler()
            compiler.addExtensionProcedure(new ExtensionProcedure("isEmpty", [PrimitiveType.STRING], PrimitiveType.BOOLEAN, args => {
                return {
                    evaluation: args[0].evaluation === "",
                    materialization: `'${args[0].evaluation === ""}'`
                }
            }, true))
            const program = compileAssert(`
                int test() {
                    String str = "";
                    if(str.isEmpty()) {
                        return 1;
                    } else {
                        return 0;
                    }
                }
            `, compiler)
            const interpreter = new Interpreter();
            let res = interpreter.runProgram(program, assertCompileCall(program,"test()"));
            assert.equal(res.result.evaluation, 1);
        })
    })
})
