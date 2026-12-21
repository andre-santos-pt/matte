import {StaticErrorType} from "../ast";

import assert from "assert";
import {JavaCompiler} from "../antlr2ast";
import {assertCompileError, assertCompile} from "./utils";

describe('Matte Interpreter Test Parsing', () => {
    describe('Parsing', () => {
        it('missing semi-colon', () => {
            const src = `
            int i = 0
            `
            const res = new JavaCompiler().compile(src)
            assert.equal(res.errors[0].type, StaticErrorType.MissingToken)
            assert.equal(res.errors[0].detail.missing, ";")
        })

        it('missing curly-brace', () => {
            const src = `
            void f() {
            
            
            `
            const res = new JavaCompiler().compile(src)
            assert.equal(res.errors[0].type, StaticErrorType.MissingToken)
            assert.equal(res.errors[0].detail.missing, "}")
        })

        it('malformed call', () => {
            const compilation = assertCompile( `
            int f(int n) {
                return n + 1;
            }
            `)
            const res = new JavaCompiler().compileCall(compilation, "f(2");
            assert.equal(res?.type, StaticErrorType.MissingToken)
        })

        it('call not found', () => {
            const compilation = assertCompile( `
            int f(int n) {
                return n + 1;
            }
            `)
            const res = new JavaCompiler().compileCall(compilation, "g(2)");
            assert.equal(res?.type, StaticErrorType.MethodNotFound)
        })

        it('malformed call trailing', () => {
            const compilation = assertCompile( `
            int f(int n) {
                return n + 1;
            }
            `)
            const res = new JavaCompiler().compileCall(compilation, "g(2)asd");
            assert.equal(res?.type, StaticErrorType.ExtraneousInput)
        })

        it('wrong args call', () => {
            const compilation = assertCompile( `
            int f(int n) {
                return n + 1;
            }
            `)
            const res = new JavaCompiler().compileCall(compilation, "f(2,1)");
            assert.equal(res?.type, StaticErrorType.NumberArgumentsMismatch)
        })

        it('visit all', () => {
            const src = `
            class X {
                void foo() {
                    int i = 0;
                }
                int bar() {
                    return 1;
                }
            }
            `
            const program = new JavaCompiler().compile(src)
        })

        it('token misconception on/off', () => {
            const src =  `
                boolean isDigit(int n) {
                    return n =< 0 && n <= 9;
                }
            `
            const compiler = new JavaCompiler()
            compiler.checkTokenMisconceptions = false;
            assertCompileError(src, StaticErrorType.SyntaxError, compiler)
            compiler.checkTokenMisconceptions = true;
            assertCompileError(src, StaticErrorType.TokenMisconception, compiler)
        })

        it('check brackets on/off', () => {
            const src =  `
                int abs(int n) {
                    if(n < 0) {
                        return -n;
                    }
                    else {
                        return n;
                    }
                
            `
            const compiler = new JavaCompiler()
            compiler.checkBracketMatching = false
            assertCompileError(src, StaticErrorType.ExtraneousInput, compiler)
            compiler.checkBracketMatching = true
            assertCompileError(src, StaticErrorType.BracketMismatch, compiler)
        })
    })


})
