import {cases, compilationError, compileAssert} from "./utils";
import {ArrayType, Declaration, PrimitiveType, Program, StaticErrorType} from "../ast";
import assert from "assert";

describe('Matte Interpreter Types', () => {
    describe('Script', () => {

        it('test', () => {
            const p = compileAssert(`
                int i = 10;
            `)
        });


        it('rejects assigning char to String', () => {
            compilationError("String text = 'a';", StaticErrorType.TypeMismatch)
        });


        it('mismatch binary', () => {
            compilationError(`
        int i = 10;
        int j = i + true;
        `, StaticErrorType.IncompatibleType
            )
        });

        it('mismatch init', () => {
            compilationError(`
        boolean i = 10;
        `, StaticErrorType.TypeMismatch
            )
        });

        it('infers var declaration types from initializers', () => {
            const program = compileAssert(`
                var count = 10;
                var enabled = true;
                var values = {1, 2, 3};
            `)

            const declarations = program?.block?.statements as Declaration[]
            assert.equal(declarations[0].type, PrimitiveType.INT)
            assert.equal(declarations[1].type, PrimitiveType.BOOLEAN)
            assert.deepEqual(declarations[2].type, new ArrayType(PrimitiveType.INT))
        });

        it('requires an initializer for var declarations', () => {
            compilationError("var count;", StaticErrorType.CannotInferType)
        });

        it('checks assignments against the inferred var type', () => {
            compilationError("var count = 10; count = 1.5;", StaticErrorType.TypeMismatch)
        });

        it('rejects var initializers without an inferable type', () => {
            compilationError("var value = null;", StaticErrorType.CannotInferType)
            compilationError("var values = {};", StaticErrorType.CannotInferType)
        });

        it('int cast rejects non-numeric expressions', () => {
            compilationError('int value = (int) true;', StaticErrorType.IncompatibleType)
        });

        it('char cast rejects non-numeric expressions', () => {
            compilationError('char value = (char) true;', StaticErrorType.IncompatibleType)
        });

        it('mismatch var', () => {
            compilationError(`
        int i = 10;
        i = 1.2;
        `, StaticErrorType.TypeMismatch
            )
        });

        it('arithmetic exp type', () => {
            const err = compilationError(`
        int i = 10 + true;
        `, StaticErrorType.IncompatibleType
            )
        });

        it('mismatch not', () => {
            compilationError(`
        int i = 10;
        boolean j = !i;
        `, StaticErrorType.IncompatibleType
            )
        });

        it('type not found integer', () => {
            compilationError(`
        integer i = 10;
        `, StaticErrorType.TypeNotFound
            )
        });

        it('if guard', () => {
            compilationError(`
        int i = 10;
        if(i) 
            i = 0;
        `, StaticErrorType.TypeMismatch
            )
        });

        it('while guard', () => {
            compilationError(`
        int i = 10;
        while(i) 
            i--;
        `, StaticErrorType.TypeMismatch
            )
        });

        it('mismatch call', () => {
            compilationError(`
            int g() {
                return 0;
            }
            
            int f() {
                if(g()) return -1;
                else return 1;
            }
        `, StaticErrorType.TypeMismatch, "f()"
            )
        });

        it('array type', () => {
            compilationError(`
            int[] arr = 10;
        `, StaticErrorType.TypeMismatch
            )
        });

        it('return type mismatch', () => {
            compilationError(`
                int f() {
                    return true;
                }
            `, StaticErrorType.TypeMismatch, "f()"
            )
        })
        it('return type void mismatch', () => {
            compilationError(`
                void f() {
                    return 10;
                }
            `, StaticErrorType.TypeMismatch, "f()"
            )
        })

        it('void return', () => {
            const p = compileAssert(`
                void f() {
                   
                }`)
            const proc = p.findProcedure("f")
            assert.equal(proc?.returnType, PrimitiveType.VOID)
        })

        it('array return', () => {
            const p = compileAssert(`
                int[] f() {
                   return null;
                }`)
            const proc = p.findProcedure("f")
            assert.deepEqual(proc?.returnType, new ArrayType(PrimitiveType.INT))
        })

        it('non-void function missing return', () => {
            compilationError(`
                int f(boolean condition) {
                    if (condition) return 1;
                }
            `, StaticErrorType.MissingReturn)
        })

        it('non-void function returns on every branch', () => {
            const p = compileAssert(`
                int f(boolean condition) {
                    if (condition) return 1;
                    else return 2;
                }
            `)
        })

        it('void return mismatch', () => {
            compilationError(`
            void f() {
                return 10;
            }
        `, StaticErrorType.TypeMismatch, "f()"
            )
        })

        it('void return nothing', () => {

            const src = `void f() {
                int i = 0;
                i++;
                return;
            }`

            cases(src, ["f()", undefined])
        })

    })
})