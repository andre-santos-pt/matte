import Range from "./Range";
import {mark, markType} from "./antlr2ast";
import {ExpressionEval, RuntimeErrorType} from "./Interpreter";
import {ParserRuleContext} from "antlr4";
import JavaGrammarParser from "./generated/JavaGrammarParser";
import {similarIds} from "./utils";

export class StaticError {
    range: Range;
    type: StaticErrorType;
    message: string;
    detail?: any;

    constructor(range: Range,
                type: StaticErrorType,
                message: string,
                detail?: any) {
        this.range = range;
        this.type = type;
        this.message = message;
        this.detail = detail;
    }
}

export enum StaticErrorType {
    TokenError = "TOKEN",
    TokenMisconception = "TOKEN_MISCONCEPTION",
    MissingToken = "MISSING_TOKEN",
    ExtraneousInput = "EXTRANEOUS_INPUT",
    BracketMismatch = "BRACKET_MISMATCH",
    SyntaxError = "SYNTAX",
    UndeclaredVariable = "VAR_NOT_FOUND",
    DuplicateVariable = "DUP_VAR",
    TypeNotFound = "TYPE_NOT_FOUND",
    TypeMismatch = "TYPE_MISMATCH",
    IncompatibleType = "INCOMPATIBLE_TYPE",
    MethodNotFound = "METHOD_NOT_FOUND",
    MissingReturn = "MISSING_RETURN",
    ImmutableVariable = "IMMUTABLE_VAR",
    Unsupported = "UNSUPPORTED",
    NumberArgumentsMismatch = "N_ARGS_MISMATCH",
    ArgumentTypesMismatch = "ARGS_TYPE_MISMATCH",
    FieldNotFound = "FIELD_NOT_FOUND",
    KeywordUsedAsIdentifier = "KEYWORD_AS_IDENTIFIER",
    CannotInferType = "CANNOT_INFER_TYPE",
    BreakOutsideLoop = "BREAK_OUTSIDE_LOOP"
}

export interface CompilationResult {
    errors: StaticError[]
    program?: Program
}

export interface Compiler {
    include(src: string): void

    compile(src: string): CompilationResult

    compileCall(program: Program, call: string): Expression | StaticError

    toSourceCode(program: Program): string

    addExtensionProcedure(ext: ExtensionProcedure): Procedure

    addExtensionType(ext: ExtensionType): void
}

export class ExtensionProcedure {
    name: string;
    namespace: string | undefined;
    paramTypes: Type[];
    returnType: Type;
    func: (...args: any[]) => ExpressionEval;
    isInstance: boolean;

    constructor(name: string, namespace: string | undefined, paramTypes: Type[], returnType: Type, func: (...args: any[]) => ExpressionEval, isInstance: boolean = false) {
        this.name = name;
        this.namespace = namespace;
        this.paramTypes = paramTypes;
        this.returnType = returnType;
        this.func = func;
        this.isInstance = isInstance;
        // if(this.func.length != paramTypes.length)
        //     throw new Error("Parameter count mismatch")
    }

    arity(): number {
        return this.paramTypes.length
    }
}

export class ExtensionType {
    name: string
    constProcedure: ExtensionProcedure // TODO multiple constructors
    operations: ExtensionProcedure[]

    constructor(name: string, constProcedure: ExtensionProcedure, ...operations: ExtensionProcedure[]) {
        this.name = name
        this.constProcedure = constProcedure
        this.operations = operations
        // if(constProcedure.arity() == 0){
        //     throw new Error("Constructor must have one parameter of type " + name)
        // }
        if (constProcedure.returnType != PrimitiveType.VOID)
            throw new Error("Constructor must have void return type")
        // operations.forEach(o => {
        //     if(o.arity() == 0)
        //         throw new Error("Operation " + o.name + " must have the first parameter of type " + name)
        //     else if(o.paramTypes[0] != this)
        //         throw new Error("Operation " + o.name + " must have the first parameter of type " + name)
        // })
    }
}

export type Type = PrimitiveType | TypeDeclaration | ArrayType

export enum PrimitiveType {
    INT = "int",
    DOUBLE = "double",
    CHAR = "char",
    BOOLEAN = "boolean",
    STRING = "String",
    VOID = "void",
    NULL = "null",
    ANY = "any"
}

export function typeName(type?: Type): string | undefined {
    if (!type)
        return undefined;
    if (isPrimitiveType(type))
        return type.toString()
    else if (type == PrimitiveType.NULL)
        return "null"
    else if (type instanceof TypeDeclaration)
        return type.name
    else if (type instanceof ArrayType)
        return typeName(type.componentType as Type) + "[]"
    else
        return type.toString()
}

export function isPrimitiveType(type: Type | undefined) {
    return type == PrimitiveType.INT || type == PrimitiveType.DOUBLE || type == PrimitiveType.CHAR || type == PrimitiveType.BOOLEAN
}

export function isNumberType(type?: Type) {
    return type == PrimitiveType.INT || type == PrimitiveType.DOUBLE || type == PrimitiveType.CHAR
}

export function isBooleanType(type?: Type) {
    return type == PrimitiveType.BOOLEAN
}

export function isReferenceType(type?: Type) {
    return type instanceof ArrayType || type instanceof TypeDeclaration
}

function isSameType(a: Type | undefined, b: Type | undefined): boolean {
    if (isPrimitiveType(a) || a instanceof TypeDeclaration)
        return a == b
    else if (a instanceof ArrayType)
        return b instanceof ArrayType && (isSameType(a.componentType, b.componentType) || a.componentType == undefined || b.componentType == undefined)
    else
        return false
}

export function typeCompatibleWith(a: Type | undefined, b: Type | undefined): boolean {
    if (b == PrimitiveType.ANY)
        return true
    else if (a == PrimitiveType.INT && b == PrimitiveType.DOUBLE)
        return true
    else if (isPrimitiveType(a) && isPrimitiveType(b) || a == "String" && b == "String")
        return a == b
    else if (b instanceof ArrayType)
        return a == PrimitiveType.NULL || a instanceof ArrayType && (isSameType(a.componentType, b.componentType))
    else if (b instanceof TypeDeclaration)
        return a == PrimitiveType.NULL || a instanceof TypeDeclaration && (a.name == b.name)
    else
        return false
}


export class ArrayType {
    componentType?: Type

    constructor(componentType?: Type) {
        this.componentType = componentType
    }

    toString(): string {
        const t = this.componentType ? typeName(this.componentType) : "?"
        return t + "[]"
    }
}

function checkTypeMismatch(errors: StaticError[], range: Range, expectedType: Type | undefined, expression: Expression, ...relatedRanges:(Range|undefined)[]): boolean {
    if(!typeCompatibleWith(expression.type, expectedType)) {
        const related = relatedRanges.filter(r => r !== undefined)
        if(expression instanceof Variable && expression.declaration.range)
            related.push(expression.declaration.range)
        errors.push({
            type: StaticErrorType.TypeMismatch,
            range,
            message: `Expected ${markType(expectedType)}`,
            detail: {
                expected: expectedType?.toString(),
                found: expression.type?.toString(),
                related,
                hint: expression.type ? `${mark(expression.range?.text ?? "")} has type ${markType(expression.type)}` : undefined
            }
        })
        return true
    }
    return false
}

export abstract class ASTNode {
    range?: Range;
    parent?: ASTNode;

    constructor(range?: Range) {
        this.range = range;
    }

    accept(visitor: ASTVisitor): void {
        visitor.visit(this);
    }

    validate(errors: StaticError[], program: Program) {
    }
}

export class Program extends ASTNode {
    block?: BlockStatement;
    procedures: Procedure[] = [];
    typeDeclarations: TypeDeclaration[] = [];

    constructor(block?: BlockStatement, procedures: Procedure[] = [], typeDeclarations: TypeDeclaration[] = []) {
        super();
        this.block = block;
        this.procedures = procedures;
        this.typeDeclarations = typeDeclarations;
    }

    findSingleType(name: string): Type | undefined {
        if (name == "int")
            return PrimitiveType.INT
        else if (name == "double")
            return PrimitiveType.DOUBLE
        else if (name == "char")
            return PrimitiveType.CHAR
        else if (name == "boolean")
            return PrimitiveType.BOOLEAN
        else if (name == "String")
            return PrimitiveType.STRING
        else if (name == "void")
            return PrimitiveType.VOID
        else
            return this.typeDeclarations.find(t => t.name == name)
    }

    checkStaticErrors(): StaticError[] {
        const errors: StaticError[] = []
        const program = this
        class VisitAll extends ASTVisitor {
            visitASTNode(node: ASTNode) {
                node.validate(errors, program)
            }
        }

        this.accept(new VisitAll())
        return errors
    }

    findProcedure(name: string, namespace: string | undefined = undefined, instance: boolean = false, paramTypes?: (Type | undefined)[]) {
        return this.procedures.find(p => p.name == name && p.namespace == namespace && p.instance == instance && (paramTypes ? p.compatibleArgTypes(paramTypes) : true))
    }

    namespaceExists(namespace: string): boolean {
        return this.procedures.find(p => p.namespace == namespace) != undefined
    }

    getNamespaces(): string[] {
        const namespaces = new Set<string>()
        this.procedures.forEach(p => {
            if(p.namespace && !p.isExtension())
                namespaces.add(p.namespace)
        })
        return Array.from(namespaces)
    }
}

export class Procedure extends ASTNode {
    name: string;
    namespace: string | undefined;
    nameRange: Range | undefined;
    parameters: Declaration[];
    instance: boolean;
    returnType?: Type; // TODO not optional
    returnTypeRange?: Range;
    body?: BlockStatement;
    foreignCode ?: (...args: any[]) => ExpressionEval

    constructor(range: Range | undefined, name: string, namespace: string | undefined, nameRange: Range | undefined, instance: boolean, parameters: Declaration[], returnType?: Type, returnTypeRange?: Range, body?: BlockStatement) {
        super(range);
        if (instance && parameters.length == 0)
            throw new Error("Instance procedures must have at least one parameter (the instance)");
        this.name = name;
        this.namespace = namespace;
        this.nameRange = nameRange;
        this.parameters = parameters;
        this.instance = instance;
        this.returnType = returnType;
        this.returnTypeRange = returnTypeRange;
        this.body = body;
    }

    compatibleArgTypes(argTypes: (Type|undefined)[]): boolean {
        if(this.parameters.length != argTypes.length)
            return false

        for(let i = 0; i < this.parameters.length; i++)
            if(!typeCompatibleWith(argTypes[i], this.parameters[i].type))
                return false
        return true
    }

    validate(errors: StaticError[], program: Program) {
        function alwaysReturns(statement: Statement): boolean {
            if (statement instanceof ReturnStatement)
                return true;
            if (statement instanceof BlockStatement)
                return statement.statements.some(alwaysReturns);
            if (statement instanceof IfStatement)
                return statement.elseBranch != undefined &&
                    alwaysReturns(statement.thenBranch) &&
                    alwaysReturns(statement.elseBranch);
            return false;
        }

        if (this.returnType !== PrimitiveType.VOID && this.body && !alwaysReturns(this.body)) {
            const visitor = new class extends ASTVisitor {
                returns: ReturnStatement[] = []

                override visitReturnStatement(r: ReturnStatement) {
                    this.returns.push(r);
                }
            }
            this.body.accept(visitor)
            errors.push({
                type: StaticErrorType.MissingReturn,
                range: this.body.endRange as Range,
                message: `This point can be reached without a returning a value`,
                detail: {
                    related: [...visitor.returns.map(r => r.range)],
                    hint: visitor.returns.length > 0 ? "The existing return statements do not cover all possible execution paths" : undefined
                }
            })
        }
        this.checkReturns(errors)
    }

    checkReturns(errors: StaticError[]): void {
        function checkReturnsAux(statement: Statement, procedure: Procedure): void {
            if (statement instanceof ReturnStatement) {
                if (statement.expression == undefined) {
                    if (procedure.returnType != PrimitiveType.VOID)
                        errors.push({
                            type: StaticErrorType.TypeMismatch,
                            range: statement.range as Range,
                            message: `Function must return a value of type ${markType(procedure.returnType)}`,
                            detail: {
                                related: [procedure.returnTypeRange]
                            }
                        })
                } else {
                    if (procedure.returnType == PrimitiveType.VOID)
                        errors.push({
                            type: StaticErrorType.TypeMismatch,
                            range: statement.expression.range as Range,
                            message: `Procedure cannot return any value (${mark("void")})`,
                            detail: {
                                related: [procedure.returnTypeRange]
                            }
                        })
                    else
                        checkTypeMismatch(errors,
                            statement.expression.range as Range,
                            procedure.returnType,
                            statement.expression as Expression,
                            procedure.returnTypeRange)
                }
            } else if (statement instanceof BlockStatement) {
                statement.statements.forEach(s => checkReturnsAux(s, procedure));
            } else if (statement instanceof IfStatement) {
                checkReturnsAux(statement.thenBranch, procedure);
                if (statement.elseBranch)
                    checkReturnsAux(statement.elseBranch, procedure);
            }
        }

        if (this.body && this.returnType)
            checkReturnsAux(this.body, this);
    }

    isExtension(): boolean {
        return this.foreignCode != undefined
    }

}

export class TypeDeclaration extends ASTNode {
    name: string;
    nameRange: Range | undefined;
    isRecord: boolean;
    fields: Declaration[];

    constructor(name: string, nameRange: Range | undefined, isRecord: boolean, fields: Declaration[]) {
        super();
        this.name = name;
        this.nameRange = nameRange;
        this.isRecord = isRecord;
        this.fields = fields;
    }

    toString(): string {
        return this.name;
    }
}


export abstract class Statement extends ASTNode {
    comment?: string;
}

export class Declaration extends Statement {
    name: string;
    nameRange?: Range;
    immutable: boolean;
    type: Type | string | undefined;
    typeRange?: Range;
    initializer?: Expression;

    constructor(range: Range | undefined, name: string, nameRange: Range | undefined, immutable: boolean, type: Type | string | undefined, typeRange: Range | undefined, initializer?: Expression) {
        if (initializer instanceof ArrayLiteralExpression && initializer.elements.length == 0)
            (initializer as ArrayLiteralExpression).type = type

        super(range);
        this.name = name;
        this.nameRange = nameRange;
        this.immutable = immutable;
        this.type = type;
        this.typeRange = typeRange;
        this.initializer = initializer;
    }

    typeResolved(): boolean {
        return typeof this.type !== "string";
    }

    validate(errors: StaticError[], program: Program) {
        if(this.initializer && this.initializer.type)
            checkTypeMismatch(errors, this.initializer.range as Range, this.type, this.initializer, this.typeRange)
    }
}

export class Assignment extends Statement {
    variable: Declaration;
    expression: Expression;

    constructor(range: Range, variable: Declaration, expression: Expression) {
        super(range);
        this.variable = variable;
        this.expression = expression;
    }

    validate(errors: StaticError[], program: Program) {
        checkTypeMismatch(errors, this.expression.range as Range, this.variable.type, this.expression, this.variable.typeRange)
    }
}

export class ArrayAssignment extends Statement {
    target: Expression;
    index: Expression;
    expression: Expression;

    constructor(range: Range, target: Expression, index: Expression, expression: Expression) {
        super(range);
        this.target = target;
        this.index = index;
        this.expression = expression;
    }

    validate(errors: StaticError[], program: Program) {
        if (!(this.target.type instanceof ArrayType))
            errors.push({
                message: "The variable must be an array reference (not " + markType(this.target.type) + ")",
                type: StaticErrorType.IncompatibleType,
                range: this.target.range as Range,
                detail: this.target instanceof Variable ? {
                    related: [this.target.declaration.typeRange]
                } : undefined
            })

        checkTypeMismatch(errors, this.index.range as Range, PrimitiveType.INT, this.index)

        if (this.target.type instanceof ArrayType) {
            const related = this.target instanceof Variable ?
                   [this.target.declaration.typeRange] : []
            checkTypeMismatch(errors, this.expression.range as Range, this.target.type.componentType, this.expression, ...related)
        }
    }
}

export class BlockStatement extends Statement {
    statements: Statement[];
    endRange?: Range;

    constructor(range: Range | undefined, statements: Statement[], endRange?: Range) {
        super(range);
        this.statements = statements;
        this.endRange = endRange;
    }
}

export class IfStatement extends Statement {
    guard: Expression;
    thenBranch: Statement;
    elseBranch?: Statement;

    constructor(range: Range, condition: Expression, thenBranch: Statement, elseBranch: Statement | undefined) {
        super(range);
        this.guard = condition;
        this.thenBranch = thenBranch;
        this.elseBranch = elseBranch;
    }

    validate(errors: StaticError[], program: Program) {
        checkTypeMismatch(errors, this.guard.range as Range, PrimitiveType.BOOLEAN, this.guard)
    }
}

export class WhileStatement extends Statement {
    guard: Expression;
    body: Statement;

    constructor(range: Range, condition: Expression, body: Statement) {
        super(range);
        this.guard = condition;
        this.body = body;
    }

    validate(errors: StaticError[], program: Program) {
        checkTypeMismatch(errors, this.guard.range as Range, PrimitiveType.BOOLEAN, this.guard)
    }
}

export class BreakStatement extends Statement {

    validate(errors: StaticError[], program: Program) {
        let parent = this.parent
        while (parent != null && !(parent instanceof Procedure)) {
            if (parent instanceof WhileStatement)
                return
            parent = parent?.parent
        }
        errors.push({
            message: "Break statement outside a loop",
            type: StaticErrorType.BreakOutsideLoop,
            range: this.range as Range
        })
    }
}

export class AssertStatement extends Statement {
    condition: Expression;
    detail?: Expression;

    constructor(range: Range, condition: Expression, detail?: Expression) {
        super(range);
        this.condition = condition;
        this.detail = detail;
    }

    validate(errors: StaticError[], program: Program) {
        checkTypeMismatch(errors, this.condition.range as Range, PrimitiveType.BOOLEAN, this.condition)
    }
}

export class ReturnStatement extends Statement {
    expression?: Expression;

    constructor(range: Range | undefined, expression?: Expression) {
        super(range);
        this.expression = expression;
    }

    returnRange(): Range | undefined {
        if (this.range)
            return new Range(this.range?.start, this.range?.start + 6, this.range?.line, this.range?.column, "return")
        else
            return this.range
    }
}

export class CallStatement extends Statement {
    expression: CallExpression

    constructor(range: Range, expression: CallExpression) {
        super(range);
        this.expression = expression;
    }
}

export abstract class Expression extends ASTNode {
    type?: Type

    constructor(range: Range | undefined, type?: Type) {
        super(range);
        this.type = type;
    }

    getChildren(): Expression[] {
        return []
    }

    setLoose() {
        this.range = undefined
        this.getChildren().forEach(c => c.setLoose())
    }

    isSimple() {
        return false;
    }
}


export abstract class Literal<T> extends Expression {
    abstract value: T

    isSimple(): boolean {
        return true
    }
}

export class IntLiteral extends Literal<number> {
    value: number;

    constructor(range: Range | undefined, value: number) {
        super(range, PrimitiveType.INT);
        this.value = value;
    }
}

export class DoubleLiteral extends Literal<number> {
    value: number;

    constructor(range: Range | undefined, value: number) {
        super(range, PrimitiveType.DOUBLE);
        this.value = value;
    }
}

export class BooleanLiteral extends Literal<boolean> {
    value: boolean;

    constructor(range: Range | undefined, value: boolean) {
        super(range, PrimitiveType.BOOLEAN);
        this.value = value;
    }
}

export class StringLiteral extends Literal<string> {
    value: string;

    constructor(range: Range | undefined, value: string) {
        super(range, PrimitiveType.STRING);
        this.value = value;
    }
}

export class CharLiteral extends Literal<number> {
    value: number;

    constructor(range: Range | undefined, value: number) {
        super(range, PrimitiveType.CHAR);
        this.value = value;
    }
}

export class NullLiteral extends Literal<undefined> {
    value: undefined

    constructor(range: Range) {
        super(range, PrimitiveType.NULL);
    }
}

export class Variable extends Expression {
    declaration: Declaration;

    constructor(range: Range | undefined, declaration: Declaration) {
        super(range, declaration.type);
        this.declaration = declaration;
    }

    isSimple(): boolean {
        return true
    }
}

export class ConditionalExpression extends Expression {
    condition: Expression;
    trueCase: Expression;
    falseCase: Expression;

    constructor(range: Range, condition: Expression, trueCase: Expression, falseCase: Expression) {
        super(range, isSameType(trueCase.type, falseCase.type) ? trueCase.type : undefined)
        this.condition = condition
        this.trueCase = trueCase
        this.falseCase = falseCase
    }

    validate(errors: StaticError[], program: Program) {
        if (!checkTypeMismatch(errors, this.condition.range as Range, PrimitiveType.BOOLEAN, this.condition) &&
            !isSameType(this.trueCase.type, this.falseCase.type))
            errors.push({
                message: "The type of this expression (" + markType(this.falseCase) + ") is not the same as the other alternative expression (" + markType(this.trueCase.type) + ")",
                type: StaticErrorType.IncompatibleType,
                range: this.falseCase.range as Range,
                detail: {
                    related: this.trueCase.range
                }
            })
    }
}

export abstract class UnaryExpression extends Expression {
    operator: string;
    expression: Expression;

    protected constructor(range: Range, operator: string, expression: Expression, type?: Type) {
        super(range, type);
        this.operator = operator;
        this.expression = expression;
    }

    getChildren(): Expression[] {
        return [this.expression]
    }

    abstract evaluate(expression: Expression, expressionEval: ExpressionEval): ExpressionEval
}

export class Negation extends UnaryExpression {
    constructor(range: Range, expression: Expression) {
        super(
            range,
            "-",
            expression,
            isNumberType(expression.type)
                ? (expression.type == PrimitiveType.CHAR ? PrimitiveType.INT : expression.type)
                : undefined
        );
    }

    validate(errors: StaticError[], program: Program) {
        if (!isNumberType(this.expression.type))
            errors.push({
                message: "Unary operator - can only be applied to numeric expressions",
                type: StaticErrorType.IncompatibleType,
                range: this.expression.range as Range,
                detail: {
                    hint: "The expression " + mark(this.expression.range?.text ?? "") + " is of type " + markType(this.expression.type)
                }
            })
    }

    evaluate(expression: Expression, expressionEval: ExpressionEval): ExpressionEval {
        return {
            evaluation: -expressionEval.evaluation,
            materialization: "-(" + expressionEval.materialization + ")"
        };
    }
}

export class LogicalNot extends UnaryExpression {
    constructor(range: Range, expression: Expression) {
        super(range, "!", expression, expression.type === PrimitiveType.BOOLEAN ? PrimitiveType.BOOLEAN : undefined);
    }

    validate(errors: StaticError[], program: Program) {
        if (this.expression.type !== PrimitiveType.BOOLEAN)
            errors.push({
                message: "Unary operator ! can only be applied to boolean expressions",
                type: StaticErrorType.IncompatibleType,
                range: this.expression.range as Range,
                detail: {
                    hint: "The expression " + mark(this.expression.range?.text ?? "") + " is of type " + markType(this.expression.type)
                }
            })
    }

    evaluate(expression: Expression, expressionEval: ExpressionEval): ExpressionEval {
        return {
            evaluation: !expressionEval.evaluation,
            materialization: "!" + expressionEval.materialization
        };
    }
}

export class CastExpression extends Expression {
    castType: PrimitiveType.INT | PrimitiveType.DOUBLE | PrimitiveType.CHAR;
    expression: Expression;

    constructor(range: Range, castType: PrimitiveType.INT | PrimitiveType.DOUBLE | PrimitiveType.CHAR, expression: Expression) {
        super(range, castType);
        this.castType = castType;
        this.expression = expression;
    }

    validate(errors: StaticError[], program: Program) {
        if (!isNumberType(this.expression.type))
            errors.push({
                message: `${this.castType} cast can only be applied to numeric expressions`,
                type: StaticErrorType.IncompatibleType,
                range: this.expression.range as Range
            })
    }

    getChildren(): Expression[] {
        return [this.expression]
    }
}




export class ArrayLiteralExpression extends Expression {
    elements: Expression[];

    constructor(range: Range, elements: Expression[]) {
        const types = [...new Set(elements.map(e => e.type).filter(t => !(t instanceof ArrayType && t.componentType == undefined)))]
        const commontype = types.find(t => types.filter(x => typeCompatibleWith(x, t)).length == types.length)

        super(range, new ArrayType(commontype));
        if (commontype == PrimitiveType.DOUBLE)
            this.elements = elements.map(e => e instanceof IntLiteral ? new DoubleLiteral(e.range, e.value) : e);
        else
            this.elements = elements;
    }

    isEmpty(): boolean {
        return this.elements.length == 0
    }

    validate(errors: StaticError[], program: Program) {
        const types = [...new Set(this.elements.map(element => element.type))]
        const commonType = types.find(type => types.every(candidate => typeCompatibleWith(candidate, type)))
        if (this.elements.length != 0 && !commonType)
            errors.push({
                message: "Expressions do not have a common compatible type",
                type: StaticErrorType.IncompatibleType,
                range: this.range as Range
            })
    }

    getChildren(): Expression[] {
        return this.elements
    }
}

export class ArrayAllocationExpression extends Expression {
    componentType: Type | string;
    dimensions: Expression[];

    constructor(range: Range, componentType: Type | string, dimensions: Expression[]) {
        super(range, dimensions.reduce<Type | string>(type => new ArrayType(type), componentType));
        this.componentType = componentType;
        this.dimensions = dimensions;
    }

    getChildren(): Expression[] {
        return this.dimensions
    }
}

function isArrayType(type?: Type) {
    return type instanceof ArrayType
}


export class ArrayElementExpression extends Expression {
    target: Expression;
    index: Expression;

    constructor(range: Range, target: Expression, index: Expression) {
        super(range, target.type instanceof ArrayType ? target.type.componentType : undefined);
        this.target = target;
        this.index = index;
    }

    validate(errors: StaticError[], program: Program) {
        if (!isArrayType(this.target.type))
            errors.push({
                message: "The variable must be an array reference (not " + markType(this.target.type) + ")",
                type: StaticErrorType.IncompatibleType,
                range: this.target.range as Range,
                detail: this.target instanceof Variable ? {
                    related: [this.target.declaration.typeRange]
                } : undefined
            })

        checkTypeMismatch(errors, this.index.range as Range, PrimitiveType.INT, this.index)
    }

    getChildren(): Expression[] {
        return [this.target, this.index]
    }
}

export class ArrayLengthExpression extends Expression {
    target: Expression;

    constructor(range: Range, target: Expression) {
        super(range, PrimitiveType.INT);
        this.target = target;
    }

    validate(errors: StaticError[], program: Program) {
        if (!isArrayType(this.target.type))
            errors.push({
                message: "The variable must be an array reference (not " + markType(this.target.type) + ")",
                type: StaticErrorType.IncompatibleType,
                range: this.target.range as Range,
                detail: this.target instanceof Variable ? {
                    related: [this.target.declaration.typeRange]
                } : undefined
            })
    }

    getChildren(): Expression[] {
        return [this.target]
    }
}

export abstract class BinaryExpression extends Expression {
    operator: string;
    left: Expression;
    right: Expression;

    protected constructor(range: Range, operator: string, left: Expression, right: Expression, type?: Type) {
        super(range, type);
        this.operator = operator;
        this.left = left;
        this.right = right;
    }

    getChildren(): Expression[] {
        return [this.left, this.right]
    }

    abstract evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval
}

export abstract class ArithmeticExpression extends BinaryExpression {
    constructor(range: Range, operator: string, left: Expression, right: Expression) {
        const type =
            !isNumberType(left.type) || !isNumberType(right.type) ? undefined :
                (left.type == PrimitiveType.DOUBLE || right.type == PrimitiveType.DOUBLE ? PrimitiveType.DOUBLE : PrimitiveType.INT)
        super(range, operator, left, right, type)
    }

    validate(errors: StaticError[], program: Program) {
        if (!isNumberType(this.left.type))
            errors.push({
                message: "Number expected in the " + mark(this.operator) + " operation",
                type: StaticErrorType.IncompatibleType,
                range: this.left.range as Range
            })

        if (!isNumberType(this.right.type))
            errors.push({
                message: "Number expected in the " + mark(this.operator) + " operation",
                type: StaticErrorType.IncompatibleType,
                range: this.right.range as Range
            })
    }
}

export class Addition extends ArithmeticExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return {
            materialization: leftEval.evaluation + " + " + rightEval.evaluation,
            evaluation: leftEval.evaluation + rightEval.evaluation
        };
    }
}

export class Division extends ArithmeticExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        if(rightEval.evaluation == 0)
            throw {
                type: RuntimeErrorType.DivisionByZero,
                message: "Division by zero",
                range: right.range
            }
        const evaluation = left.type != PrimitiveType.DOUBLE && right.type != PrimitiveType.DOUBLE
            ? (leftEval.evaluation / rightEval.evaluation) | 0
            : leftEval.evaluation / rightEval.evaluation
        return {
            materialization: leftEval.evaluation + " / " + rightEval.evaluation,
            evaluation
        };
    }
}

export class Remainder extends ArithmeticExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        if(rightEval.evaluation == 0)
            throw {
                type: RuntimeErrorType.DivisionByZero,
                message: "Division by zero",
                range: right.range
            }
        return {
            materialization: leftEval.evaluation + " % " + rightEval.evaluation,
            evaluation: leftEval.evaluation % rightEval.evaluation
        };
    }
}

export class Subtraction extends ArithmeticExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return {
            materialization: leftEval.evaluation + " - " + rightEval.evaluation,
            evaluation: leftEval.evaluation - rightEval.evaluation
        };
    }
}

export class Multiplication extends ArithmeticExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return {
            materialization: leftEval.evaluation + " * " + rightEval.evaluation,
            evaluation: leftEval.evaluation * rightEval.evaluation
        };
    }
}

export abstract class RelationalExpression extends BinaryExpression {
    constructor(range: Range, operator: string, left: Expression, right: Expression) {
        super(range, operator, left, right, PrimitiveType.BOOLEAN)
    }

    validate(errors: StaticError[], program: Program) {
        if (this.operator == "==" || this.operator == "!=") {
            if (this.left instanceof NullLiteral || this.right instanceof NullLiteral) {
                if (this.left instanceof NullLiteral && !isReferenceType(this.right.type))
                    errors.push({
                        message: this.right.range?.text + " does not have a reference type",
                        type: StaticErrorType.IncompatibleType,
                        range: this.range as Range
                    })

                if (this.right instanceof NullLiteral && !isReferenceType(this.left.type))
                    errors.push({
                        message: this.left.range?.text + " does not have a reference type",
                        type: StaticErrorType.IncompatibleType,
                        range: this.range as Range
                    })
            } else if (this.left.type != this.right.type) {
                errors.push({
                    message: "Operands have incompatible types; " + this.left.range?.text + " is " + markType(this.left.type) + " and " + this.right.range?.text + " is " + markType(this.right.type),
                    type: StaticErrorType.IncompatibleType,
                    range: this.range as Range
                })
            }
        }

        if (this.operator == '<' || this.operator == '<=' || this.operator == '>' || this.operator == '>=') {
            if (!isNumberType(this.left.type))
                errors.push({
                    message: "Number is expected to perform the comparison " + mark(this.operator),
                    type: StaticErrorType.IncompatibleType,
                    range: this.left.range as Range
                })

            if (!isNumberType(this.right.type))
                errors.push({
                    message: "Number is expected to perform the comparison " + mark(this.operator),
                    type: StaticErrorType.IncompatibleType,
                    range: this.right.range as Range
                })
        }
    }

    static validOperator(op: string) {
        return op == '==' || op == '!=' || op == '<' || op == '<=' || op == '>' || op == '>='
    }
}

export class Equality extends RelationalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return { materialization: leftEval.evaluation + " == " + rightEval.evaluation, evaluation: leftEval.evaluation === rightEval.evaluation };
    }
}

export class Inequality extends RelationalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return { materialization: leftEval.evaluation + " != " + rightEval.evaluation, evaluation: leftEval.evaluation !== rightEval.evaluation };
    }
}

export class LessThan extends RelationalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return { materialization: leftEval.evaluation + " < " + rightEval.evaluation, evaluation: leftEval.evaluation < rightEval.evaluation };
    }
}

export class LessThanOrEqual extends RelationalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return { materialization: leftEval.evaluation + " <= " + rightEval.evaluation, evaluation: leftEval.evaluation <= rightEval.evaluation };
    }
}

export class GreaterThan extends RelationalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return { materialization: leftEval.evaluation + " > " + rightEval.evaluation, evaluation: leftEval.evaluation > rightEval.evaluation };
    }
}

export class GreaterThanOrEqual extends RelationalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return { materialization: leftEval.evaluation + " >= " + rightEval.evaluation, evaluation: leftEval.evaluation >= rightEval.evaluation };
    }
}

export abstract class LogicalExpression extends BinaryExpression {
    constructor(range: Range, operator: string, left: Expression, right: Expression) {
        super(range, operator, left, right, PrimitiveType.BOOLEAN)
    }

    validate(errors: StaticError[], program: Program) {
        if (!isBooleanType(this.left.type))
            errors.push({
                message: "Boolean expected (not " + markType(this.left.type) + ")",
                type: StaticErrorType.IncompatibleType,
                range: this.left.range as Range
            })

        if (!isBooleanType(this.right.type))
            errors.push({
                message: "Boolean expected (not " + markType(this.right.type) + ")",
                type: StaticErrorType.IncompatibleType,
                range: this.right.range as Range
            })
    }
}

export class Conjunction extends LogicalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return {
            materialization: leftEval.evaluation + " && " + rightEval.evaluation,
            evaluation: leftEval.evaluation && rightEval.evaluation
        };
    }
}

export class Disjunction extends LogicalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return {
            materialization: leftEval.evaluation + " || " + rightEval.evaluation,
            evaluation: leftEval.evaluation || rightEval.evaluation
        };
    }
}

export class Xor extends LogicalExpression {
    evaluate(left: Expression, leftEval: ExpressionEval, right: Expression, rightEval: ExpressionEval): ExpressionEval {
        return {
            materialization: leftEval.evaluation + " ^ " + rightEval.evaluation,
            evaluation: leftEval.evaluation !== rightEval.evaluation
        };
    }
}


export class CallExpression extends Expression {
    procedure: Procedure | undefined;
    procedureNameRange: Range | undefined;
    args: Expression[];
    instanceCall: boolean;

    constructor(range: Range, proc: Procedure | undefined, procedureNameRange: Range | undefined, args: Expression[], instanceCall: boolean) {
        // TODO arg types
        super(range, proc instanceof Procedure ? proc.returnType : undefined);
        this.procedure = proc;
        this.procedureNameRange = procedureNameRange;
        this.args = args;
        this.instanceCall = instanceCall;
    }

    getChildren(): Expression[] {
        return this.args
    }

    validate(errors: StaticError[], program: Program) {
        if (!this.procedure)
            errors.push({
                message: `Method not found`,
                type: StaticErrorType.MethodNotFound,
                range: this.procedureNameRange ?? this.range as Range
            })
    }
}

export class NewObjectExpression extends Expression {
    args: Expression[];
    typeRange: Range;

    constructor(range: Range, type: Type | undefined, typeRange: Range, args: Expression[]) {
        // TODO arg types
        super(range, type);
        this.args = args;
        this.typeRange = typeRange;
    }

    validate(errors: StaticError[], program: Program) {
        if(!this.type) {
            const similar = program.typeDeclarations.filter(t => similarIds(t.name, this.typeRange.text ?? ""))
            errors.push({
                message: "Type not found (" + mark(this.typeRange.text ?? "") + ")",
                type: StaticErrorType.TypeNotFound,
                range: this.typeRange,
                detail: {
                    hint: similar.length > 0 ? "Do you mean " + similar.map(t => mark(t.name)).join(", ") + "?" : undefined
                }
            })
        }
    }

    getChildren(): Expression[] {
        return this.args
    }
}

type FieldTarget = Variable | ArrayElementExpression | NewObjectExpression

export class FieldAccessExpression extends Expression {
    target: FieldTarget;
    fieldName: string;
    fieldNameRange: Range;

    static isFieldTarget(obj: any): obj is FieldTarget {
        return (
            obj instanceof Variable ||
            obj instanceof ArrayElementExpression ||
            obj instanceof NewObjectExpression
        );
    }

    constructor(range: Range, target: Expression, fieldName: string, fieldNameRange: Range) {
        let type: Type | undefined
        if (FieldAccessExpression.isFieldTarget(target) && isArrayType(target.type)) {
            if (fieldName == "length")
                type = PrimitiveType.INT
        } else if (FieldAccessExpression.isFieldTarget(target) && target.type instanceof TypeDeclaration) {
            type = target.type.fields.find(field => field.name == fieldName)?.type
        }

        super(range, type);
        this.target = target as FieldTarget;
        this.fieldName = fieldName;
        this.fieldNameRange = fieldNameRange;
    }

    validate(errors: StaticError[], program: Program) {
        if (!FieldAccessExpression.isFieldTarget(this.target)) {
            errors.push({
                message: "Invalid expression for field access",
                type: StaticErrorType.IncompatibleType,
                range: (this.target as Expression).range as Range
            })
            return
        }

        if (isArrayType(this.target.type)) {
            if (this.fieldName != "length")
                errors.push({
                    message: "Invalid field " + mark(this.fieldName) + " for arrays",
                    type: StaticErrorType.FieldNotFound,
                    range: this.fieldNameRange
                })
        } else if (this.target.type instanceof TypeDeclaration) {
            if (!this.target.type.fields.some(field => field.name == this.fieldName))
                errors.push({
                    message: "Field " + mark(this.fieldName) + " is not declared in type " + markType(this.target.type),
                    type: StaticErrorType.FieldNotFound,
                    range: this.fieldNameRange
                })
        } else {
            errors.push({
                message: "Not a valid target",
                type: StaticErrorType.Unsupported,
                range: this.target.range as Range
            })
        }
    }

    getChildren(): Expression[] {
        return [this.target]
    }
}

export function setASTParents(root: ASTNode): void {
    class ParentVisitor extends ASTVisitor {
        private currentParent?: ASTNode;

        override visit(node: ASTNode): void {
            const previousParent = this.currentParent;
            node.parent = previousParent;
            this.currentParent = node;
            try {
                super.visit(node);
            } finally {
                this.currentParent = previousParent;
            }
        }
    }

    new ParentVisitor().visit(root);
}

export function visitAll(program: Program) {
    class VisitAll extends ASTVisitor {
        visitASTNode(node: ASTNode) {
            console.log(node)
        }
    }

    program.accept(new VisitAll())
}

export class ASTVisitor {
    visit(node: ASTNode): void {
        this.visitASTNode(node);
        if (node instanceof Program)
            this.visitProgram(node);
        else if (node instanceof Procedure)
            this.visitProcedure(node);
        else if (node instanceof TypeDeclaration)
            this.visitTypeDeclaration(node);
        else if (node instanceof Declaration)
            this.visitDeclaration(node);
        else if (node instanceof Assignment)
            this.visitAssignment(node);
        else if (node instanceof ArrayAssignment)
            this.visitArrayAssignment(node);
        else if (node instanceof BlockStatement)
            this.visitBlockStatement(node);
        else if (node instanceof IfStatement)
            this.visitIfStatement(node);
        else if (node instanceof WhileStatement)
            this.visitWhileStatement(node);
        else if (node instanceof BreakStatement)
            this.visitBreakStatement(node);
        else if (node instanceof AssertStatement)
            this.visitAssertStatement(node);
        else if (node instanceof ReturnStatement)
            this.visitReturnStatement(node);
        else if (node instanceof CallStatement)
            this.visitCallStatement(node);
        else if (node instanceof IntLiteral)
            this.visitIntLiteral(node);
        else if (node instanceof DoubleLiteral)
            this.visitDoubleLiteral(node);
        else if (node instanceof BooleanLiteral)
            this.visitBooleanLiteral(node);
        else if (node instanceof StringLiteral)
            this.visitStringLiteral(node);
        else if (node instanceof NullLiteral)
            this.visitNullLiteral(node);
        else if (node instanceof Variable)
            this.visitVariable(node);
        else if (node instanceof ConditionalExpression)
            this.visitConditionalExpression(node);
        else if (node instanceof CastExpression)
            this.visitCastExpression(node);
        else if (node instanceof UnaryExpression)
            this.visitUnaryExpression(node);
        else if (node instanceof ArithmeticExpression)
            this.visitArithmeticExpression(node);
        else if (node instanceof RelationalExpression)
            this.visitRelationalExpression(node);
        else if (node instanceof LogicalExpression)
            this.visitLogicalExpression(node);
        else if (node instanceof ArrayLiteralExpression)
            this.visitArrayLiteralExpression(node);
        else if (node instanceof ArrayAllocationExpression)
            this.visitArrayAllocationExpression(node);
        else if (node instanceof ArrayElementExpression)
            this.visitArrayElementExpression(node);
        else if (node instanceof ArrayLengthExpression)
            this.visitArrayLengthExpression(node);
        else if (node instanceof CallExpression)
            this.visitCallExpression(node);
        else if (node instanceof NewObjectExpression)
            this.visitNewObjectExpression(node);
        else if (node instanceof FieldAccessExpression)
            this.visitFieldAccessExpression(node);
    }

    visitProgram(program: Program): void {
        program.block?.accept(this);
        program.procedures.forEach(procedure => procedure.accept(this));
        program.typeDeclarations.forEach(typeDeclaration => typeDeclaration.accept(this));
    }

    visitASTNode(_node: ASTNode): void {
    }

    visitProcedure(procedure: Procedure): void {
        procedure.parameters.forEach(parameter => parameter.accept(this));
        procedure.body?.accept(this);
    }

    visitTypeDeclaration(typeDeclaration: TypeDeclaration): void {
        typeDeclaration.fields.forEach(field => field.accept(this));
    }

    visitDeclaration(declaration: Declaration): void {
        declaration.initializer?.accept(this);
    }

    visitAssignment(assignment: Assignment): void {
        assignment.expression.accept(this);
    }

    visitArrayAssignment(assignment: ArrayAssignment): void {
        assignment.target.accept(this);
        assignment.index.accept(this);
        assignment.expression.accept(this);
    }

    visitBlockStatement(block: BlockStatement): void {
        block.statements.forEach(statement => statement.accept(this));
    }

    visitIfStatement(statement: IfStatement): void {
        statement.guard.accept(this);
        statement.thenBranch.accept(this);
        statement.elseBranch?.accept(this);
    }

    visitWhileStatement(statement: WhileStatement): void {
        statement.guard.accept(this);
        statement.body.accept(this);
    }

    visitBreakStatement(_statement: BreakStatement): void {
    }

    visitAssertStatement(statement: AssertStatement): void {
        statement.condition.accept(this);
        statement.detail?.accept(this);
    }

    visitReturnStatement(statement: ReturnStatement): void {
        statement.expression?.accept(this);
    }

    visitCallStatement(statement: CallStatement): void {
        statement.expression.accept(this);
    }

    visitExpression(expression: Expression): void {
        expression.getChildren().forEach(child => child.accept(this));
    }

    visitIntLiteral(expression: IntLiteral): void {
        this.visitExpression(expression);
    }

    visitDoubleLiteral(expression: DoubleLiteral): void {
        this.visitExpression(expression);
    }

    visitBooleanLiteral(expression: BooleanLiteral): void {
        this.visitExpression(expression);
    }

    visitStringLiteral(expression: StringLiteral): void {
        this.visitExpression(expression);
    }

    visitNullLiteral(expression: NullLiteral): void {
        this.visitExpression(expression);
    }

    visitVariable(expression: Variable): void {
        this.visitExpression(expression);
    }

    visitConditionalExpression(expression: ConditionalExpression): void {
        expression.condition.accept(this);
        expression.trueCase.accept(this);
        expression.falseCase.accept(this);
    }

    visitCastExpression(expression: CastExpression): void {
        this.visitExpression(expression);
    }

    visitUnaryExpression(expression: UnaryExpression): void {
        this.visitExpression(expression);
    }

    visitArithmeticExpression(expression: ArithmeticExpression): void {
        this.visitExpression(expression);
    }

    visitRelationalExpression(expression: RelationalExpression): void {
        this.visitExpression(expression);
    }

    visitLogicalExpression(expression: LogicalExpression): void {
        this.visitExpression(expression);
    }

    visitArrayLiteralExpression(expression: ArrayLiteralExpression): void {
        this.visitExpression(expression);
    }

    visitArrayAllocationExpression(expression: ArrayAllocationExpression): void {
        this.visitExpression(expression);
    }

    visitArrayElementExpression(expression: ArrayElementExpression): void {
        this.visitExpression(expression);
    }

    visitArrayLengthExpression(expression: ArrayLengthExpression): void {
        this.visitExpression(expression);
    }

    visitCallExpression(expression: CallExpression): void {
        this.visitExpression(expression);
    }

    visitNewObjectExpression(expression: NewObjectExpression): void {
        this.visitExpression(expression);
    }

    visitFieldAccessExpression(expression: FieldAccessExpression): void {
        this.visitExpression(expression);
    }
}
