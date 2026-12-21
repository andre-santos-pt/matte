import {
    assertCompileCall,
    assertCompileRun,
    cases,
    compilationError,
    assertCompile, script
} from "./utils";
import assert from "assert";
import {ExtensionProcedure, PrimitiveType, StaticErrorType} from "../ast";
import {Interpreter} from "../Interpreter";
import {JavaCompiler} from "../antlr2ast";

describe('Matte Strings and Chars', () => {
    describe('String', () => {
        it('char', () => {
            script(`
        char c = 'a';
        `, new Map()
                .set("c", "a".charCodeAt(0))
            )
        });


        it('casts ints to chars', () => {
            script(`
        char letter = (char) 65;
        char variable = (char) 66;
        int code = 67;
        char fromVariable = (char) code;
        `, new Map()
                .set("letter", "A".charCodeAt(0))
                .set("variable", "B".charCodeAt(0))
                .set("code", 67)
                .set("fromVariable", "C".charCodeAt(0))
            )
        });


        it('performs arithmetic on char variables', () => {
            script(`
        char letter = 'A';
        int plus = letter + 1;
        int minus = letter - 1;
        int times = letter * 2;
        int divided = letter / 2;
        int remainder = letter % 10;
        int unaryMinus = -letter;
        double withDouble = letter + 0.5;
        `, new Map()
                .set("letter", "A".charCodeAt(0))
                .set("plus", 66)
                .set("minus", 64)
                .set("times", 130)
                .set("divided", 32)
                .set("remainder", 5)
                .set("unaryMinus", -65)
                .set("withDouble", 65.5)
            )
        });


        it('char primitive and literals', () => {
            cases(`
                char getChar() {
                    char first = 'a';
                    char[] letters = {'b', 'c'};
                    return 'z';
                }
                char echo(char value) {
                    return value;
                }
            `, ["getChar()", "z".charCodeAt(0)],
                ["echo('q')", "q".charCodeAt(0)])
        });

        it('string charAt', () => {
            script(`
                String s = "hello";
                char first = s.charAt(0);
                char last = s.charAt(s.length() - 1);
            `,
                new Map()
                    .set("s", "hello")
                    .set("first", "h".charCodeAt(0))
                    .set("last", "o".charCodeAt(0))
            );
        });

        it('string equals and getChars', () => {
            script(`
                String s = "hello";
                boolean same = s.equals("hello");
                boolean different = s.equals("world");
                char[] chars = {'x', 'x', 'x', 'x', 'x'};
                s.getChars(1, 4, chars, 1);
                char[] allChars = s.toCharArray();
            `,
                new Map()
                    .set("s", "hello")
                    .set("same", true)
                    .set("different", false)
                    .set("chars", ["x".charCodeAt(0), "e".charCodeAt(0), "l".charCodeAt(0), "l".charCodeAt(0), "x".charCodeAt(0)])
                    .set("allChars", Array.from("hello", character => character.charCodeAt(0)))
            );
        });

        it('string', () => {
            script(`
        String hello = "ola";
        String helloQuote = "ola" + "??";
        String helloExc = hello + "!";
        String hello123 = hello + 123;
        String helloNum = 123 + hello;
      
        `, new Map()
                .set("hello", "ola")
                .set("helloQuote", "ola??")
                .set("helloExc", "ola!")
                .set("hello123", "ola123")
                .set("helloNum", "123ola")
            )
        });


        it('string default extensions', () => {
            const program = assertCompile(`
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
            assert.equal(res?.result.evaluation, "o".charCodeAt(0));
        })

        it('string extension', () => {
            const compiler = new JavaCompiler()
            compiler.addExtensionProcedure(new ExtensionProcedure("isEmpty", PrimitiveType.STRING, [PrimitiveType.STRING], PrimitiveType.BOOLEAN, args => {
                return {
                    evaluation: args[0].evaluation === "",
                    materialization: `'${args[0].evaluation === ""}'`
                }
            }, true))
            const program = assertCompile(`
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
            assert.equal(res?.result.evaluation, 1);
        })
    })
})