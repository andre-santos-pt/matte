import {
    ArithmeticExpression,
    ArrayAllocationExpression,
    ArrayAssignment,
    ArrayElementExpression,
    ArrayLengthExpression,
    ArrayLiteralExpression,
    AssertStatement,
    Assignment,
    ASTNode,
    BinaryExpression,
    BlockStatement,
    BooleanLiteral,
    BreakStatement,
    CallExpression,
    CallStatement,
    CastExpression,
    CharLiteral,
    ConditionalExpression,
    Declaration,
    DoubleLiteral,
    Expression,
    FieldAccessExpression,
    IfStatement,
    IntLiteral,
    NewObjectExpression,
    NullLiteral,
    PrimitiveType,
    Procedure,
    Program,
    RelationalExpression,
    ReturnStatement,
    Statement,
    StaticErrorType,
    StringLiteral,
    Type,
    TypeDeclaration,
    UnaryExpression,
    Variable,
    WhileStatement
} from "./ast";
import Range from "./Range";

import {last} from "./utils";


export interface InterpreterResult {
    runtimeError: RuntimeError | undefined;
    result?: any;
    type?: Type;
    trace?: TraceEntry;
}

export interface TraceEntry {
    stack: StackFrame,
    children?: TraceEntry[],
    parent?: TraceEntry,
    range?: Range,
    materialization?: string,
    evaluation?: any,
    uuid?: string,
    call?: boolean,
    returnStatement?: boolean,
    error?: RuntimeError,
    extension?: any
}

export interface RuntimeError {
    type: RuntimeErrorType;
    message: string;
    range?: Range;
}

export enum RuntimeErrorType {
    DivisionByZero,
    ArrayIndexOutOfBounds,
    NullPointer,
    StackOverflow,
    MaxIterationsReached,
    NumberOverflow,
    NoMainMethod,
    AssertionFailed
}

interface StackFrame {
    variables: Map<string, TraceVariable>
}

interface TraceVariable {
    name: string;
    type: Type | undefined;
    evaluation: any;
    materialization: any;
    declaration?: Range;
    uuid?: string;
}

export interface ExpressionEval {
    evaluation?: any;
    materialization?: string;
    extension?: any;
    uuid?: string;
}


export class Interpreter {
    private readonly maxLoopIterations?: number
    private readonly maxCallStack?: number

    constructor(maxLoopIterations?: number, maxCallStack: number = 100) {
        this.maxLoopIterations = maxLoopIterations
        this.maxCallStack = maxCallStack
    }

    private procedures: Procedure[] = []

    private scope: StackFrame[] = []
    private traceStack: TraceEntry[] = []
    private loopCount = new Map()
    private trace?: TraceEntry = undefined

    traceOn: boolean = true

    private cloneStackFrame(frame: StackFrame): StackFrame {
        return {
            variables: new Map(Array.from(frame.variables, ([name, variable]) => [
                name,
                {...variable, evaluation: structuredClone(variable.evaluation)}
            ]))
        }
    }

    private cloneTrace(entry?: TraceEntry, clones = new Map<TraceEntry, TraceEntry>()): TraceEntry | undefined {
        if (!entry)
            return undefined
        const existing = clones.get(entry)
        if (existing)
            return existing

        const copy: TraceEntry = {
            ...entry,
            stack: this.cloneStackFrame(entry.stack),
            evaluation: structuredClone(entry.evaluation),
            children: entry.children ? [] : undefined,
            parent: undefined
        }
        clones.set(entry, copy)
        copy.children = entry.children?.map(child => this.cloneTrace(child, clones)!)
        copy.parent = this.cloneTrace(entry.parent, clones)
        return copy
    }


    private clearState() {
        this.scope = []
        this.traceStack = []
        this.loopCount = new Map()
        this.trace = undefined
    }

    runProgram(program: Program, call?: Expression): InterpreterResult | undefined {
        if(program.checkStaticErrors().length > 0) {
            console.log("Program has errors")
            return undefined
        }
        this.clearState()
        this.procedures = program.procedures;
        if (program.block) {
            this.scope.push({
                variables: new Map()
            })
            if(this.traceOn) {
                this.trace = {
                    stack: this.cloneStackFrame(last(this.scope)),
                    children: [],
                }
                this.traceStack.push(this.trace)
            }
            return this.tryRun(() => {
                // script execution
                this.addTrace((program.block as BlockStatement), false, false, undefined, undefined);
                (program.block as BlockStatement).statements.forEach(i => this.execute(i));
                this.addTrace((program.block as BlockStatement), false, false, undefined, undefined)
                this.scope.pop()
                return {
                    runtimeError: undefined,
                    result: undefined,
                    type: undefined,
                    trace: this.cloneTrace(this.trace)
                }
            })
        } else {
            const main = this.procedures.find(p => p.name == "main" && p.parameters.length == 0)
            if(!call && main)
                call = new CallExpression(
                    new Range(0, 0, 1, 1, "main()"),
                    main,
                    new Range(0, 0, 1, 1, "main()"),
                    [],
                    false
                )
            if(!call)
                return {
                    runtimeError: {
                        type: RuntimeErrorType.NoMainMethod,
                        message: "No main method found and no call provided"
                    },
                    result: undefined,
                    type: undefined,
                    trace: undefined
                }
            return this.tryRun(() => ({
                runtimeError: undefined,
                result: this.evaluate(call as Expression),
                type: call?.type,
                trace: this.cloneTrace(this.trace),
            }));
        }
    }

    private tryRun(exec: () => InterpreterResult): InterpreterResult {
        try {
            return exec();
        } catch (e: any) {
            if (e.runtimeError) {
                return {
                    runtimeError: e.runtimeError,
                    result: undefined,
                    trace: this.cloneTrace(this.trace)
                }
            } else throw e
        }
    }

    private loopIteration(loop: WhileStatement) {
        if (this.maxLoopIterations) {
            if (this.loopCount.has(loop)) {
                const value = this.loopCount.get(loop)
                if (value === this.maxLoopIterations)
                    this.addTraceRuntimeError(loop, {
                        type: RuntimeErrorType.MaxIterationsReached,
                        message: "Maximum number of loop iterations reached (" + this.maxLoopIterations + ")",
                        range: loop.range
                    })
                this.loopCount.set(loop, value + 1);
            } else
                this.loopCount.set(loop, 1);
        }
    }

    private loopEnd(loop: WhileStatement) {
        if (this.maxLoopIterations)
            this.loopCount.set(loop, 0);
    }

    private topScope(): StackFrame {
        return this.scope[this.scope.length - 1];
    }

    private resolveVariable(id: string): TraceVariable | undefined {
        let v = this.topScope().variables.get(id)
        if (v)
            return v
        else {
            // TODO: resolve at AST translation
            const thisVar = this.topScope().variables.get("this")
            if (thisVar && thisVar.evaluation.hasOwnProperty(id))
                return thisVar.evaluation[id]
            else
                return undefined
        }
    }

    private addTrace(node: ASTNode, call: boolean, isReturn: boolean, evaluation: any, materialization?: string, uuid?: string, extension?: any) {
        if (!this.traceOn)
            return

        const t = this.addTraceRange(node.range, call, isReturn, evaluation, materialization, uuid, extension)
        if (t && call && (node instanceof NewObjectExpression || node instanceof CallExpression)) {
            this.traceStack.push(t)
            if (!this.trace) {
                this.trace = t
                t.range = node instanceof CallExpression
                    ? node.procedure?.nameRange
                    : node.type instanceof TypeDeclaration ? node.type.nameRange : node.range
            }
        }
    }

    private addCallTraceEnd(call: CallExpression, evaluation: any, materialization: any) {
        if (!this.traceOn)
            return

        if (this.traceStack.length > 1)
            this.traceStack.pop()

        this.addTrace(call, false, false, evaluation, materialization, undefined, undefined)
    }


    private addTraceRange(range: Range | undefined, call: boolean, returnStatement: boolean, evaluation: any, materialization?: string, uuid?: string, extension?: any): TraceEntry | undefined {
        if (!this.traceOn)
            return

        const entry = {
            stack: this.scope.length == 0 ? {variables: new Map()} : this.cloneStackFrame(last(this.scope)),
            range,
            materialization,
            evaluation: structuredClone(evaluation),
            uuid,
            call,
            children: call ? [] : undefined,
            parent: last(this.traceStack),
            returnStatement,
            extension
        }
        if (range != undefined)
            last(this.traceStack)?.children?.push(entry)
        return entry
    }

    private addTraceRuntimeError(node: ASTNode, error: RuntimeError) {
        if (this.traceOn)
            last(this.traceStack).children?.push({
                stack: this.cloneStackFrame(last(this.scope)),
                range: node.range,
                error
            });
        throw {
            runtimeError: error
        }
    }


    private execute(s: Statement) {
        if (s instanceof BlockStatement)
            s.statements.forEach(i => this.execute(i));
        else if (s instanceof Declaration) {
            if (s.initializer == null) {
                this.topScope().variables.set(s.name, {
                    name: s.name,
                    type: s.type,
                    evaluation: undefined,
                    materialization: undefined,
                    declaration: s.range
                })
            } else {
                const exp = this.evaluate(s.initializer as Expression)
                if(s.initializer.isSimple())
                    this.addTrace(s.initializer, false, false, exp.evaluation, exp.materialization, exp.uuid)
                this.topScope().variables.set(s.name, {
                    name: s.name,
                    type: s.type,
                    evaluation: exp.evaluation,
                    materialization: exp.materialization,
                    declaration: s.range,
                    uuid: exp.uuid
                })
            }
        } else if (s instanceof Assignment) {
            const exp = this.evaluate(s.expression);

            function paren(mat: string | undefined): string | undefined {
                if (mat == undefined)
                    return ""
                else if (mat.includes(" "))
                    return "(" + mat + ")"
                else
                    return mat
            }

            const assVar = this.resolveVariable(s.variable.name)
            if (!assVar)
                throw new Error("Unresolved variable: " + s.variable.name)

            if (s.expression instanceof BinaryExpression && s.expression.left instanceof Variable && s.expression.left.declaration == s.variable) {
                assVar.materialization = paren(assVar?.materialization) + " " + s.expression.operator + " " + this.evaluate(s.expression.right).evaluation
            } else if (s.expression instanceof BinaryExpression && s.expression.right instanceof Variable && s.expression.right.declaration == s.variable) {
                assVar.materialization = this.evaluate(s.expression.left).evaluation + " " + s.expression.operator + " " + paren(assVar?.materialization)
            } else {
                if(s.expression.isSimple())
                    this.addTrace(s.expression, false, false, exp.evaluation, exp.materialization, exp.uuid)
                assVar.materialization = exp.materialization
            }
            assVar.evaluation = exp.evaluation
            assVar.uuid = exp.uuid
        } else if (s instanceof ArrayAssignment) {
            const arrayVal = this.evaluate(s.target).evaluation

            if (arrayVal == null)
                this.addTraceRuntimeError(s.target, {
                        type: RuntimeErrorType.NullPointer,
                        message: "Reference is null",
                        range: s.target.range
                    }
                )

            const index = this.evaluate(s.index).evaluation
            if (index < 0 || index >= arrayVal.length)
                this.addTraceRuntimeError(s.index, {
                        type: RuntimeErrorType.ArrayIndexOutOfBounds,
                        message: "Array index out of bounds: " + index,
                        range: s.target.range
                    }
                )

            const exp = this.evaluate(s.expression)
            if(s.expression.isSimple())
                this.addTrace(s.expression, false, false, exp.evaluation, exp.materialization, exp.uuid)
            arrayVal[index] = exp.evaluation
        } else if (s instanceof IfStatement) {
            const conditionVal = this.evaluate(s.guard);
            if (conditionVal.evaluation)
                this.execute(s.thenBranch);
            else if (s.elseBranch)
                this.execute(s.elseBranch as Statement);
        } else if (s instanceof WhileStatement) {
            while (true) {
                this.loopIteration(s)
                const conditionVal = this.evaluate(s.guard)
                if (!conditionVal.evaluation) break;
                try {
                    this.execute(s.body);
                } catch (e: any) {
                    if (e.break_)
                        break
                    else
                        throw e
                }
            }
            this.loopEnd(s)
        } else if (s instanceof BreakStatement) {
            this.addTrace(s, false, false, undefined)
            throw {
                break_: true
            }
        } else if (s instanceof AssertStatement) {
            if (!this.evaluate(s.condition).evaluation) {
                let detail: string | undefined
                if (s.detail) {
                    const value = this.evaluate(s.detail).evaluation
                    detail = typeof value === "string" ? value : this.prettyPrint(value)
                }
                this.addTraceRuntimeError(s, {
                    type: RuntimeErrorType.AssertionFailed,
                    message: detail === undefined ? "Assertion failed" : `Assertion failed: ${detail}`,
                    range: s.condition.range
                })
            }
        } else if (s instanceof CallStatement) {
            if (s.expression instanceof CallExpression)
                this.invocation(s.expression)
        } else if (s instanceof ReturnStatement) {
            if (s.expression) {
                if (!s.expression.isSimple())
                    this.addTraceRange(s.returnRange(), false, true, undefined, this.materialize(s.expression))
                let exp = this.evaluate(s.expression, true)
                this.addTraceRange(s.expression.range, false, true, exp.evaluation, this.prettyPrint(exp.evaluation))
                this.addTraceRange(s.returnRange(), false, false, undefined, undefined, undefined, "invocation-termination")
                throw exp
            } else {
                this.addTrace(s, false, true, undefined, undefined)
                throw {
                    evaluation: undefined,
                    materialization: undefined
                }
            }
        } else
            throw new Error("Unsupported statement type: " + (s as any).constructor.name);
    }


    private materialize(e: Expression): string | undefined {
        if (e instanceof Variable) {
            let variable = this.resolveVariable(e.declaration.name)
            if (Array.isArray(variable?.evaluation))
                return this.prettyPrint(variable?.evaluation)
            else
                return variable?.evaluation?.toString()
        } else if (e instanceof BinaryExpression) {
            return this.materialize(e.left) + " " + e.operator + " " + this.materialize(e.right)
        } else if (e instanceof CallExpression) {
            return e.procedure?.name + "(" + e.args.map(a => this.materialize(a)).join(", ") + ")"
        } else {
            let text = e.range?.text
            if (e.type == PrimitiveType.DOUBLE && text?.indexOf('.') == -1)
                text += ".0";
            return text;
        }
    }

    private prettyPrint(value: any): string {
        if (Array.isArray(value))
            return "[" + value.map(e => this.prettyPrint(e)).join(", ") + "]"
        else if (typeof value == "object")
            return JSON.stringify(value)
        else if(typeof value == "string")
                return `"${value}"`
        else if (value == null)
            return "null"
        else
            return value.toString()
    }

    private evaluate(e: Expression, isReturn: boolean = false):
        ExpressionEval {
        if (e instanceof Variable) {
            let variable = this.resolveVariable(e.declaration.name)
            return {
                evaluation: variable?.evaluation,
                materialization: e.type == PrimitiveType.DOUBLE && Number.isInteger(variable?.evaluation) ? variable?.materialization + ".0" : variable?.materialization,
                uuid: variable?.uuid
            }
        } else if (e instanceof IntLiteral)
            return {
                evaluation: e.value,
                materialization: e.value.toString()
            }

        else if (e instanceof DoubleLiteral)
            return {
                evaluation: e.value,
                materialization: e.value.toString()
            }

        else if (e instanceof BooleanLiteral)
            return {
                evaluation: e.value,
                materialization: e.value.toString()
            }
        else if (e instanceof CharLiteral)
            return {
                evaluation: e.value,
                materialization: `'${String.fromCharCode(e.value)}'`
            }
        else if (e instanceof StringLiteral)
            return {
                evaluation: e.value,
                materialization: `\"${e.value.toString()}\"`
            }

        else if (e instanceof NullLiteral)
            return {
                evaluation: null,
                materialization: "null"
            }
        else if (e instanceof ConditionalExpression) {
            const condVal = this.evaluate(e.condition);
            return condVal.evaluation ? this.evaluate(e.trueCase) : this.evaluate(e.falseCase)
        } else if (e instanceof CastExpression) {
            const expVal = this.evaluate(e.expression);
            const value = e.castType === PrimitiveType.INT ? Math.trunc(expVal.evaluation) :
                e.castType === PrimitiveType.CHAR ? expVal.evaluation & 0xffff : expVal.evaluation;
            const evaluation = value === 0 ? 0 : value;
            const materialization = `(${e.castType}) ${expVal.materialization ?? this.prettyPrint(expVal.evaluation)}`;
            this.addTrace(e, false, isReturn, evaluation, materialization);
            return {evaluation, materialization};
        } else if (e instanceof UnaryExpression) {
            const expVal = this.evaluate(e.expression);
            if (e.operator === "-") {
                const evaluation = -expVal.evaluation;
                const materialization = "-(" + expVal.materialization + ")";
                this.addTrace(e, false, isReturn, evaluation, materialization);
                return {
                    evaluation,
                    materialization
                }
            } else if (e.operator === "!") {
                const evaluation = !expVal.evaluation;
                const materialization = "!(" + expVal.materialization + ")";
                this.addTrace(e, false, isReturn, evaluation, materialization);
                return {
                    evaluation,
                    materialization
                }
            } else
                throw {
                    message: "Unsupported unary operator:" + e.operator,
                    compilation: StaticErrorType.Unsupported,
                    range: e.range,
                    detail: "INTERPRETER-evaluate"
                }

        } else if (e instanceof BinaryExpression) {
            let evaluation = undefined
            let materialization = undefined
            if (['&&', '||'].includes(e.operator)) {
                [evaluation, materialization] = this.handleLogical(e.left, e.right, e.operator)
            } else {
                const leftVal = this.evaluate(e.left);
                const rightVal = this.evaluate(e.right);

                if (e.operator == '+' && (typeof leftVal.evaluation === "string" || typeof rightVal.evaluation === "string"))
                    evaluation = leftVal.evaluation.toString() + rightVal.evaluation.toString()

                else if (ArithmeticExpression.validOperator(e.operator)) {
                    if ((e.operator == '/' || e.operator == '%') && rightVal.evaluation === 0)
                        this.addTraceRuntimeError(e, {
                            type: RuntimeErrorType.DivisionByZero,
                            message: "Division by zero",
                            range: e.range
                        })

                    evaluation = this.handleArithmetic(
                        e.left, leftVal,
                        e.right, rightVal,
                        e.operator);

                    if (evaluation > 2147483647 || evaluation < -2147483648)
                        this.addTraceRuntimeError(e, {
                            type: RuntimeErrorType.NumberOverflow,
                            message: "Number overflow",
                            range: e.range
                        })
                } else if (RelationalExpression.validOperator(e.operator))
                    evaluation = this.handleComparison(
                        e.left, leftVal,
                        e.right, rightVal,
                        e.operator);

                const left = e.left.type == PrimitiveType.DOUBLE && Number.isInteger(leftVal.evaluation) ? leftVal.evaluation.toString() + ".0" : leftVal.evaluation
                const right = e.right.type == PrimitiveType.DOUBLE && Number.isInteger(rightVal.evaluation) ? rightVal.evaluation.toString() + ".0" : rightVal.evaluation
                materialization = left + " " + e.operator + " " + right;
            }

            if (evaluation === undefined)
                throw {
                    message: "Unsupported binary operator:" + e.operator,
                    compilation: StaticErrorType.Unsupported,
                    range: e.range,
                    detail: "INTERPRETER-evaluate"
                }

            this.addTrace(e, false, isReturn, evaluation, materialization)
            return {
                evaluation,
                materialization
            }
        } else if (e instanceof CallExpression) {
            return this.invocation(e as CallExpression, isReturn)
        }
        else if (e instanceof NewObjectExpression) {
            if (!(e.type instanceof TypeDeclaration))
                throw new Error("Cannot instantiate a non-object type")
            const obj: any = {$type: e.type.name}
            const args = e.args.map(a => this.evaluate(a))
            if (e.type.isRecord) {
                e.type.fields.forEach((f, i) => {
                    obj[f.name] = f.name
                    obj[f.name] = args[i]
                    obj[f.name].declaration = f.range
                    obj[f.name].type = f.type
                })
            } else {
                e.type.fields.forEach((f, i) => {
                    obj[f.name] = f.name
                    obj[f.name] = f.initializer ? this.evaluate(f.initializer) : this.defaultEvaluation(f.type)
                    obj[f.name].declaration = f.range
                    obj[f.name].type = f.type
                })
            }
            const materialization = `new ${e.type.name}(${args.map(a => a.materialization || a.evaluation).join(", ")})`;
            this.addTrace(e, true, false, obj);
            if (!e.type.isRecord) {

                // TODO to translation
                const constructor = this.procedures.find(procedure =>
                    procedure.instance &&
                    procedure.name === "$init" &&
                    procedure.parameters[0]?.type === e.type
                );
                if (constructor) {
                    const constructorCall = new CallExpression(e.range as Range, constructor, e.range as Range, e.args, true);
                    const constructorResult = this.invocation(
                        constructorCall,
                        false,
                        {
                            evaluation: obj,
                            materialization,
                            uuid: crypto.randomUUID()
                        },
                        args
                    );
                    if (constructor.foreignCode && constructorResult.evaluation !== undefined) {
                        return {
                            ...constructorResult,
                            materialization: constructorResult.materialization ?? materialization,
                            uuid: constructorResult.uuid ?? crypto.randomUUID()
                        };
                    }
                }
            }
            return {
                evaluation: obj,
                materialization,
                uuid: crypto.randomUUID()
            }
        }

        else if (e instanceof FieldAccessExpression) {
            // TODO null check
            const objVal = this.evaluate(e.target)
            if (objVal.evaluation == null)
                this.addTraceRuntimeError(
                    e.target,
                    {
                        type: RuntimeErrorType.NullPointer,
                        message: "Reference is null",
                        range: e.target.range
                    }
                )
            return {
                evaluation: objVal.evaluation[e.fieldName].evaluation,
                materialization: `${objVal.materialization}.${e.fieldName}`
            }
        } else if (e instanceof ArrayLiteralExpression) {
            const array = e.elements.map(el => this.evaluate(el).evaluation)
            return {
                evaluation: array,
                materialization: undefined, //"[" + array.join() + "]"
                uuid: crypto.randomUUID()
            }
        } else if (e instanceof ArrayAllocationExpression) {
            const lengths = e.dimensions.map(dimension => this.evaluate(dimension).evaluation as number)
            const allocate = (dimension: number): any[] => {
                const array = Array.from({length: lengths[dimension]})
                if (dimension + 1 < lengths.length)
                    for (let i = 0; i < array.length; i++)
                        array[i] = allocate(dimension + 1)
                else if (e.componentType == PrimitiveType.INT)
                    array.fill(0)
                return array
            }
            const array = allocate(0)
            return {
                evaluation: array,
                materialization: undefined, // "[" + array.join() + "]"
                uuid: crypto.randomUUID()
            }
        } else if (e instanceof ArrayElementExpression) {
            const arrayVal = this.evaluate(e.target).evaluation as Array<any>

            // TODO null check

            const index = this.evaluate(e.index).evaluation
            if (index < 0 || index >= arrayVal.length)
                this.addTraceRuntimeError(e.index, {
                        type: RuntimeErrorType.ArrayIndexOutOfBounds,
                        message: "Array index out of bounds: " + index,
                        range: e.index.range
                    }
                )

            return {
                evaluation: arrayVal[index],
                materialization: undefined // TODO
            }
        } else if (e instanceof ArrayLengthExpression) {
            const array = this.evaluate(e.target)
            if (array.evaluation == null)
                this.addTraceRuntimeError(e.target, {
                    type: RuntimeErrorType.NullPointer,
                    message: "Reference is null",
                    range: e.target.range
                })
            return {
                evaluation: array.evaluation.length,
                materialization: `${array.materialization}.length`
            }
        } else throw {
            message: "Unsupported expression type:" + e.range?.text,
            compilation: StaticErrorType.Unsupported,
            range: e.range,
            detail: "INTERPRETER"
        }
    }


    private invocation(
        call: CallExpression,
        isReturn = false,
        instanceValue?: ExpressionEval,
        evaluatedArguments?: ExpressionEval[]
    ):
        ExpressionEval {
        if (this.scope.length == this.maxCallStack)
            this.addTraceRuntimeError(call, {
                    type: RuntimeErrorType.StackOverflow,
                    message: "Maximum size of call stack reached (" + this.maxCallStack + ")",
                    range: call.range
                }
            )
        const p = call.procedure
        if(!p)
            return {
                evaluation: undefined,
                materialization: undefined
            }
        let thisVal: ExpressionEval | undefined = undefined
        let args = call.args
        const variables: Map<string, TraceVariable> = new Map()
        if (p.instance) {
            if (instanceValue) {
                thisVal = instanceValue;
            } else {
                thisVal = this.evaluate(call.args[0])
                args = args.slice(1, args.length)
            }
            variables.set("this", {
                name: "this",
                type: p.parameters[0].type,
                evaluation: thisVal.evaluation,
                materialization: thisVal.materialization,
                uuid: thisVal.uuid
            })
        }
        const offset = p.instance ? 1 : 0
        const argValues = evaluatedArguments ?? args.map(e => this.evaluate(e))
        argValues.forEach((eVal, i) => {
            variables.set(p.parameters[i + offset].name, {
                name: p.parameters[i + offset].name,
                type: p.parameters[i + offset].type,
                evaluation: eVal.evaluation,
                materialization: eVal.materialization,
                declaration: p.parameters[i + offset].range,
                uuid: eVal.uuid
            })
        })
        let mat: string
        if (p.instance)
            mat = p.name === "$init"
                ? thisVal?.materialization ?? ""
                : thisVal?.materialization + "." + p.name + "(" + argValues.map(a => this.prettyPrint(a?.evaluation)).join(", ") + ")"
        else
            mat = p.name + "(" + argValues.map(a => this.prettyPrint(a?.evaluation)).join(", ") + ")"

        if(p.foreignCode) {
            this.addTrace(call, true, isReturn, undefined, mat, undefined, p.name)
            const foreignArgs = p.instance ? [thisVal, ...argValues] : argValues
            const foreignEval = p.foreignCode(foreignArgs)
            this.addCallTraceEnd(call, undefined, undefined)
            return foreignEval
        }
        else {
            this.scope.push({
                variables
            })
            this.addTrace(call, true, isReturn, undefined, mat)

            try {
                p.body?.statements?.forEach(s => this.execute(s));
            } catch (e: any) {
                if ('evaluation' in e) {
                    if(call.parent)
                        this.addCallTraceEnd(call, e.evaluation, e.materialization)
                    this.scope.pop()
                    return e
                } else
                    throw e
            }
            if (call.procedure?.returnType != PrimitiveType.VOID) {
                throw {
                    range: p.nameRange,
                    type: StaticErrorType.MissingReturn,
                    message: `Procedure ${p.name} is expected to return a value of type ${p.returnType} but no return statement was reached`
                }
            }
            this.addTraceRange(p?.body?.endRange, false, false, undefined, undefined, undefined, "invocation-termination")
            if(call.parent)
                this.addCallTraceEnd(call, undefined, undefined)
            this.scope.pop()
            return {
                evaluation: undefined,
                materialization: undefined
            }
        }
    }

    private handleArithmetic(leftExp: Expression, leftVal: any, rightExp: Expression, rightVal: any, operator: string):
        number {
        let left = leftVal.evaluation;
        let right = rightVal.evaluation;
        switch (operator) {
            case "+":
                return left + right;
            case "-":
                return left - right;
            case "*":
                return left * right;
            case "/":
                if (leftExp.type != PrimitiveType.DOUBLE && rightExp.type != PrimitiveType.DOUBLE) // char and int operands use integer division
                    return (left / right) | 0
                else
                    return left / right;
            case "%":
                return left % right;
            default:
                throw {
                    range: leftExp.range,
                    type: StaticErrorType.Unsupported,
                    message: `Unsupported operator: " + operator`,
                    detail: "INTERPRETER"
                }
        }
    }

    private handleComparison(leftExp: Expression, leftVal: any, rightExp: Expression, rightVal: any, operator: string):
        boolean {
        let left = leftVal.evaluation;
        let right = rightVal.evaluation;

        if (typeof left !== typeof right) {
            throw {
                range: leftExp.range,
                type: StaticErrorType.TypeMismatch,
                message: `Type mismatch: cannot compare ${left} with ${right}`,
                detail: "INTERPRETER-handleComparison"
            }
        }

        switch (operator) {
            case "==":
                return left === right;
            case "!=":
                return left !== right;
            case ">":
                return left > right;
            case "<":
                return left < right;
            case ">=":
                return left >= right;
            case "<=":
                return left <= right;
            default:
                throw {
                    range: leftExp.range,
                    type: StaticErrorType.Unsupported,
                    message: `Unsupported operator: " + operator`,
                    detail: "INTERPRETER-handleComparison"
                }
        }
    }

    private handleLogical(leftExp: Expression, rightExp: Expression, operator: string): [boolean, string] {
        let leftVal = this.evaluate(leftExp).evaluation;
        switch (operator) {
            case "&&":
                if (!leftVal)
                    return [false, leftVal + " && ?"]
                else {
                    const rightVal = this.evaluate(rightExp).evaluation
                    return [rightVal, leftVal + " && " + rightVal];
                }
            case "||":
                if (leftVal)
                    return [true, leftVal + " || ?"]
                else {
                    const rightVal = this.evaluate(rightExp).evaluation
                    return [rightVal, leftVal + " || " + rightVal]
                }

            default:
                throw {
                    range: leftExp.range,
                    type: StaticErrorType.Unsupported,
                    message: `Unsupported operator: " + operator`,
                    detail: "INTERPRETER-handleLogical"
                }
        }
    }


    private defaultEvaluation(type: Type | undefined): ExpressionEval {
        if (type == PrimitiveType.INT || type == PrimitiveType.DOUBLE)
            return {
                evaluation: 0
            }
        else if (type == PrimitiveType.BOOLEAN)
            return {
                evaluation: false
            }
        else
            return {
                evaluation: null
            };
    }
}
