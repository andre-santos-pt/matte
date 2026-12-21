import JavaGrammarParser, {
    AndExprContext,
    ArrayAllocExprContext,
    ArrayAssignmentContext,
    ArrayExprContext,
    ArrayLiteralBracketsContext,
    ArrayLiteralContext,
    AssertStmtContext,
    AssignmentContext,
    BinaryOpAddContext,
    BinaryOpMulContext,
    BinaryOpRelContext,
    BlockStmtContext,
    BoolExprContext,
    BoolLiteralContext,
    BracketsExprContext,
    BreakContext,
    CallContext,
    CallExprContext,
    CallLiteralContext,
    CastExprContext,
    CharExprContext,
    CharLiteralContext,
    ClassContext,
    ConditionalExprContext,
    ConstructorContext,
    DecContext,
    DeclarationContext,
    DoubleExprContext,
    DoubleLiteralContext,
    ExpContext,
    ExpLiteralContext,
    FieldExprContext,
    ForStmtContext,
    IdExprContext,
    IfElseStmtContext,
    IncContext,
    InstanceCallExprContext,
    InstanceCallLiteralContext,
    InstanceCallStatementContext,
    IntExprContext,
    IntLiteralContext,
    MethodContext,
    ModuleCallLiteralContext,
    NewCallLiteralContext,
    NullExprContext,
    NullLiteralContext,
    ObjectAllocExprContext,
    OrExprContext,
    RecordContext,
    ReturnContext,
    ScriptContext,
    StatementContext,
    StringExprContext,
    StringLiteralContext,
    TypeContext,
    UnaryOpContext,
    UnitContext,
    WhileStmtContext, XorExprContext
} from "./generated/JavaGrammarParser";
import {
    ArithmeticExpression,
    Addition,
    Subtraction,
    Multiplication,
    Division,
    Remainder,
    Equality,
    Inequality,
    LessThan,
    LessThanOrEqual,
    GreaterThan,
    GreaterThanOrEqual,
    Conjunction,
    Disjunction,
    ArrayAllocationExpression,
    ArrayAssignment,
    ArrayElementExpression,
    ArrayLengthExpression,
    ArrayLiteralExpression,
    ArrayType,
    AssertStatement,
    Assignment,
    BlockStatement,
    BooleanLiteral,
    BreakStatement,
    CallExpression,
    CallStatement,
    CastExpression,
    CharLiteral,
    CompilationResult,
    Compiler,
    ConditionalExpression,
    Declaration,
    DoubleLiteral,
    Expression,
    ExtensionProcedure,
    ExtensionType,
    FieldAccessExpression,
    IfStatement,
    IntLiteral,
    LogicalExpression,
    LogicalNot,
    Negation,
    NewObjectExpression,
    NullLiteral,
    PrimitiveType,
    Procedure,
    Program,
    RelationalExpression,
    ReturnStatement,
    setASTParents,
    Statement,
    StaticError,
    StaticErrorType,
    StringLiteral,
    Type,
    typeCompatibleWith,
    TypeDeclaration,
    typeName,
    UnaryExpression,
    Variable,
    WhileStatement, Xor
} from "./ast";
import Range from "./Range";
import JavaGrammarVisitor from "./generated/JavaGrammarVisitor";
import {
    CharStreams,
    CommonTokenStream,
    Interval,
    ParserRuleContext,
    TerminalNode,
    Token
} from "antlr4";
import {last, levenshteinSimilarity, similarIds} from "./utils";
import JavaGrammarLexer from "./generated/JavaGrammarLexer";
import {
    MatteErrorListener
} from "./MatteErrorListener";

export class JavaCompiler implements Compiler {

    private baseProgram: Program = new Program();
    private includes: string[] = [];

    checkTokenMisconceptions: boolean;
    checkBracketMatching: boolean;

    constructor(checkTokenMisconceptions: boolean = true, checkBracketMatching: boolean = true) {
        this.checkTokenMisconceptions = checkTokenMisconceptions;
        this.checkBracketMatching = checkBracketMatching;
        addStringExtensions(this)
        addMathExtensions(this)
        addParsingUtils(this)
    }

    include(src: string): void {
        this.includes.push(src);
        const compile = this.compile(this.includes.join("\n"))
        if (compile.errors.length > 0) {
            console.error("compile errors in include code", compile.errors);
            throw compile.errors[0];
        }
        this.baseProgram = compile.program!
    }

    compile(source: string): CompilationResult {
        const base = new Program(
            undefined,
            Array.from(this.baseProgram.procedures),
            Array.from(this.baseProgram.typeDeclarations)
        )
        try {
            return buildAST(source, base, this.checkTokenMisconceptions, this.checkBracketMatching)
        } catch (e: any) {
            console.error(e.stack)
            throw e
        }
    }

    compileCall(program: Program, call: string): Expression | StaticError {
        const [tokens, errorListener, parser] = getTokenStreamAndParser(call)
        let callCtx = parser.expCall()

        let parseErrors = errorListener.getParseErrors(tokens, this.checkBracketMatching)
        if (parseErrors.length != 0) {
            const err = parseErrors[0];
            return new StaticError(
                err.range ?? new Range(0, call.length, 1, 1, call),
                err.type ?? StaticErrorType.SyntaxError,
                err.message ?? "Syntax error",
                err.detail
            )
        }
        try {
            const callExp = handleExpLiteral(program, callCtx.expLiteral())
            if (callExp instanceof CallExpression || callExp instanceof NewObjectExpression)
                return callExp
            else
                return new StaticError(
                    new Range(0, call.length, 1, 1, call),
                    StaticErrorType.Unsupported,
                    "Not a valid call or object creation"
                )
        } catch (err: any) {
            return new StaticError(
                err.range ?? new Range(0, call.length, 1, 1, call),
                err.type ?? StaticErrorType.SyntaxError,
                err.message ?? "Syntax error",
                err.detail
            )
        }
    }

    toSourceCode(program: Program): string {
        return getJavaCode(program)
    }

    private createProcedureFromExtension(ext: ExtensionProcedure, instanceType: Type | undefined): Procedure {
        const params: Declaration[] = []
        if (instanceType && !ext.isInstance)
            params.push(new Declaration(undefined, "this", undefined, true, instanceType, undefined))
        params.push(...ext.paramTypes.map((t, i) => new Declaration(undefined, `$${i}`, undefined, true, t, undefined, undefined)))
        const proc = new Procedure(undefined, ext.name, ext.namespace, undefined, instanceType != undefined || ext.isInstance, params, ext.returnType)
        proc.foreignCode = ext.func
        return proc
    }

    addExtensionProcedure(ext: ExtensionProcedure) {
        const p = this.createProcedureFromExtension(ext, undefined)
        this.baseProgram.procedures.push(p)
        return p
    }

    addExtensionType(ext: ExtensionType) {
        const typeDec = new TypeDeclaration(ext.name, undefined, false, [])
        this.baseProgram.typeDeclarations.push(typeDec)
        this.baseProgram.procedures.push(this.createProcedureFromExtension(ext.constProcedure, typeDec))
        ext.operations.forEach(op => this.baseProgram.procedures.push(this.createProcedureFromExtension(op, typeDec)))
    }
}

function getTokenStreamAndParser(input: string): [CommonTokenStream, MatteErrorListener, JavaGrammarParser] {
    const errorListener = new MatteErrorListener(input)
    const chars = CharStreams.fromString(input);
    const lexer = new JavaGrammarLexer(chars);
    lexer.removeErrorListeners()
    lexer.addErrorListener(errorListener)
    const tokens = new CommonTokenStream(lexer);
    const parser = new JavaGrammarParser(tokens);
    parser.removeErrorListeners()
    parser.addErrorListener(errorListener)
    return [tokens, errorListener, parser];
}


function buildAST(source: string, baseProgram?: Program, tokenMisconceptions: boolean = true, bracketMatching: boolean = true): CompilationResult {
    globalThis.tokenMisconceptions = tokenMisconceptions
    const [tokens, errorListener, parser] = getTokenStreamAndParser(source)

    let unit = parser.unit()
    let parseErrors = errorListener.getParseErrors(tokens, bracketMatching)
    if (parseErrors.length != 0)
        return {
            errors: parseErrors
        }
    const visitor = new TreeVisitor(tokens, baseProgram)
    visitor.visitUnit(unit)
    setASTParents(visitor.program)
    return {
        errors: visitor.errors.length != 0 ? visitor.errors : visitor.program.checkStaticErrors(),
        program: visitor.program
    }
}

type ScopeEntry = {
    block: boolean;
    variables: Map<string, Declaration>;
}


export function mark(text: string): string {
    return "`" + (text ?? "") + "`";
}

export function markType(type: Type | undefined): string {
    return "`" + (typeName(type) ?? "") + "`";
}

class LineComment {
    range: Range;
    text: string;

    constructor(range: Range, text: string) {
        this.range = range;
        this.text = text;
    }
}

class TreeVisitor extends JavaGrammarVisitor<any> {
    program: Program;
    varScope: ScopeEntry[] = [];
    typeContext?: TypeDeclaration = undefined
    tokenStream: CommonTokenStream
    comments: LineComment[] = [];
    errors: StaticError[] = [];

    constructor(tokenStream: CommonTokenStream, program: Program = new Program()) {
        super();
        this.tokenStream = tokenStream
        this.program = program
        this.comments = this.attachComments(this.tokenStream)
    }

    attachComments(tokens: CommonTokenStream): LineComment[] {
        return tokens.tokens
            .filter(token => token.type === JavaGrammarLexer.LINE_COMMENT)
            .map(token => new LineComment(this.rangeToken(token), token.text.substring(2).trim()))
    }

    private streamText(ctx: ParserRuleContext) {
        return this.tokenStream.getText(new Interval(ctx.start, ctx.stop))
    }

    private rangeContext(ctx: ParserRuleContext): Range {
        const start = ctx.start.start;
        const end = (ctx.stop?.stop ?? start) + 1; // Handle cases where _stop might be undefined
        return new Range(
            start,
            end,
            ctx.start.line,
            ctx.start.column,
            this.streamText(ctx)
        );
    }

    private rangeContextTo(from: ParserRuleContext, to: ParserRuleContext): Range {
        const start = from.start.start;
        const end = (to.stop?.stop || start) + 1; // Handle cases where _stop might be undefined
        return new Range(
            start,
            end,
            from.start.line,
            to.start.column,
            this.tokenStream.getText(new Interval(start, end))
        );
    }


    private rangeToken(token: Token): Range {
        return new Range(
            token.start,
            token.stop + 1,
            token.line,
            token.column,
            this.tokenStream.getText(new Interval(token, token))
        );
    }

    private rangeTerminal(node: TerminalNode): Range {
        return this.rangeToken(node.symbol)
    }

    private rangeTokenTo(from: Token, to: Token): Range {
        return new Range(
            from.start,
            to.stop + 1,
            from.line,
            to.column,
            this.tokenStream.getText(new Interval(from, to))
        );
    }

    topScope(): Map<string, Declaration> {
        return this.varScope[this.varScope.length - 1].variables;
    }

    varLookupNoError(name: string, idCtx: TerminalNode): Declaration | undefined {
        for (let i = this.varScope.length - 1; i >= 0; i--) {
            const scope = this.varScope[i].variables;
            if (scope.has(name))
                return scope.get(name)!

            if (this.typeContext) {
                if (name == "this")
                    return new Declaration(this.rangeTerminal(idCtx), "this", undefined, true, this.typeContext, undefined)

                const find = this.typeContext.fields.find(f => f.name == name)
                if (find)
                    return find
            }

            if (!this.varScope[i].block)
                break
        }
        return undefined
    }

    varLookup(name: string, idCtx: TerminalNode, exp?: Expression): Declaration {
        let varLookUp = this.varLookupNoError(name, idCtx)
        if (varLookUp)
            return varLookUp

        let varsInScope: Declaration[] = []
        for (let i = this.varScope.length - 1; i >= 0; i--)
            varsInScope.push(...Array.from(this.varScope[i].variables.values()))

        let hint: string | undefined  = exp && exp.type ? "If the intention is to have a new variable, write its type " + (exp.type == PrimitiveType.NULL ? "" : "(" + markType(exp.type) + ") ") + "before the name." : undefined;

        if(varsInScope.length > 0) {
            if(hint)
                hint += "\n"
            else
                hint = ""
            hint +=  "Valid variables to refer at this point are: " + varsInScope.map(v => mark(v.name)).join(", ")
        }

        if(hint === "")
            hint = undefined

        this.errors.push({
            type: StaticErrorType.UndeclaredVariable,
            range: this.rangeTerminal(idCtx),
            message: `Variable ${mark(name)} not found`,
            detail: {
                related: [...varsInScope.map(v => v.nameRange)],
                hint: hint
            }
        })
        const range = this.rangeTerminal(idCtx)
        return new Declaration(range, name, range, false, undefined, undefined) // TODO revise Foreign type
    }


    findType(ctx: TypeContext): Type | undefined {
        const name = ctx._id.text
        let type: Type | undefined = this.program.findSingleType(name)
        if (!type) {
            const similar = this.program.typeDeclarations.filter(t => similarIds(t.name, name))
            this.errors.push({
                type: StaticErrorType.TypeNotFound,
                range: this.rangeContext(ctx),
                message: `Type not found: ${mark(name)}`,
                detail: {
                    hint: similar.length > 0 ? "Do you mean " + similar.map(t => mark(t.name)).join(", ") + "?" : undefined
                }
            })
        }
        for (let d = 0; d < ctx.arrayDim_list().length; d++)
            type = new ArrayType(type)
        return type
    }

    visitUnit = (ctx: UnitContext) => {
        if (ctx.script())
            this.program.block = this.visitScript(ctx.script())
        else {
            const typeMap: [TypeDeclaration, MethodContext[], ConstructorContext[]][] = []
            for (let i = 0; i < ctx.getChildCount(); i++)
                if (ctx.getChild(i) instanceof RecordContext) {
                    let typeDeclaration = this.visitRecord(ctx.getChild(i) as RecordContext);
                    typeMap.push([typeDeclaration, (ctx.getChild(i) as RecordContext).method_list(), []])
                    this.program.typeDeclarations.push(typeDeclaration)
                } else if (ctx.getChild(i) instanceof ClassContext) {
                    let typeDeclaration = this.visitClass(ctx.getChild(i) as ClassContext);
                    const members = (ctx.getChild(i) as ClassContext).member_list();
                    typeMap.push([
                        typeDeclaration,
                        members.filter(m => m.method() != null).map(m => m.method()),
                        members.filter(m => m.constructor_() != null).map(m => m.constructor_())
                    ])
                    this.program.typeDeclarations.push(typeDeclaration)

                    const clazz = ctx.getChild(i) as ClassContext
                    clazz.member_list().filter(m => m.method() && m.method().STATIC()).forEach(m => {
                        this.addMethodDeclaration(m.method(), clazz._id.text)
                    })
                }

            // top-level methods
            for (let i = 0; i < ctx.getChildCount(); i++) {
                if (ctx.getChild(i) instanceof MethodContext)
                    this.addMethodDeclaration(ctx.getChild(i) as MethodContext, undefined);
            }

            typeMap.forEach(tm => {
                const type = tm[0]
                const methodContexts = tm[1]
                const constructorContexts = tm[2]
                this.typeContext = type
                methodContexts.forEach(method => {
                    const procedure = this.findMethodInType(type, method._id.text)
                    if (procedure)
                        procedure.body = this.visitMethod(method)
                })
                constructorContexts.forEach(constructor => {
                    const procedure = this.findMethodInType(type, "$init")
                    if (procedure)
                        procedure.body = this.parseConstructorBody(constructor)
                })
                this.typeContext = undefined
            })

            const topLevelMethods = ctx.children?.filter(c => c instanceof MethodContext) ?? []

            for (let i = 0; i < topLevelMethods.length; i++) {
                const c = topLevelMethods[i]
                const proc = this.program.findProcedure(c._id.text, undefined, false)
                if (proc)
                    proc.body = this.visitMethod(c)
                else
                    this.errors.push({
                        type: StaticErrorType.MethodNotFound,
                        range: this.rangeToken(c._id),
                        message: `No method named ${mark(c._id.text)} found`,
                    })
            }
            typeMap.forEach(tm => {
                this.typeContext = tm[0]
                tm[1].forEach(m => {
                    if(m.STATIC()) {
                        const proc = this.program.findProcedure(m._id.text, tm[0].name, false)
                        if (proc)
                            proc.body = this.visitMethod(m)
                        else
                            this.errors.push({
                                type: StaticErrorType.MethodNotFound,
                                range: this.rangeToken(m._id),
                                message: `No method named ${mark(m._id.text)} found in class ${tm[0].name}`,
                            })
                    }
                })
                this.typeContext = undefined
            })
        }
    }

    private addMethodDeclaration(mctx: MethodContext, namespace: string | undefined) {
        const params = mctx.params() ? mctx.params().param_list().map(p => {
            let type = this.findType(p.type_())
            return new Declaration(
                this.rangeContext(p),
                p._id.text,
                this.rangeToken(p._id),
                false,
                type ?? p.type_().getText(),
                this.rangeContext(p.type_()),
            )
        }) : []
        let type = this.findType(mctx.type_())
        this.program.procedures.push(new Procedure(
            this.rangeContext(mctx),
            mctx._id.text,
            namespace,
            this.rangeToken(mctx._id),
            false,
            params,
            type,
            this.rangeContext(mctx.type_()),
            undefined
        ))
    }

    visitScript = (ctx: ScriptContext) => {
        this.varScope.push({
            block: false,
            variables: new Map<string, Declaration>()
        })
        let statements: Statement[] = ctx.statement_list().flatMap(stmt => {
            return this.visit(stmt)
        })
        this.varScope.pop()
        return new BlockStatement(this.rangeContext(ctx), statements)
    }

    visitRecord = (ctx: RecordContext) => {
        const typedec = new TypeDeclaration(
            ctx._id.text,
            this.rangeToken(ctx._id),
            true,
            []
        )
        ctx.method_list().forEach(mctx => {
            this.addInstanceMethod(typedec, mctx)
        })

        ctx.params().param_list().forEach(p => {
            let type = this.findType(p.type_())
            const dec = new Declaration(
                this.rangeContext(p),
                p._id.text,
                this.rangeToken(p._id),
                true,
                type ?? p.type_().getText(),
                this.rangeContext(p.type_())
            )
            typedec.fields.push(dec)

            this.program.procedures.push(new Procedure(
                undefined,
                p._id.text,
                typedec.name,
                undefined,
                true,
                [new Declaration(this.rangeToken(ctx._id), "this", undefined, true, typedec, undefined)],
                type,
                this.rangeContext(p.type_()),
                new BlockStatement(undefined, [
                    new ReturnStatement(undefined, new Variable(undefined, dec))
                ])
            ))
        })
        return typedec
    }

    addInstanceMethod(typedec: TypeDeclaration, mctx: MethodContext) {
        const params = mctx.params() ? mctx.params().param_list().map(p => {
            let type = this.findType(p.type_())
            return new Declaration(
                this.rangeContext(p),
                p._id.text,
                this.rangeToken(p._id),
                true,
                type ?? p.type_().getText(),
                this.rangeContext(p.type_())
            )
        }) : []

        let type = mctx.type_().getText() == typedec.name ? typedec : this.findType(mctx.type_())
        this.program.procedures.push(new Procedure(
            this.rangeContext(mctx),
            mctx._id.text,
            typedec.name,
            this.rangeToken(mctx._id),
            true,
            [new Declaration(undefined, "this", undefined, true, typedec, undefined)].concat(params),
            type,
            this.rangeContext(mctx.type_()),
            undefined
        ))
    }


    visitClass = (ctx: ClassContext) => {
        const typedec = new TypeDeclaration(
            ctx._id.text,
            this.rangeToken(ctx._id),
            false,
            ctx.member_list().filter(m => m.field() != null).map(f =>
                new Declaration(
                    this.rangeContext(f),
                    f.field().ID().getText(),
                    this.rangeToken(f.field()._id),
                    f.field().FINAL() != null,
                    this.findType(f.field().type_()) ?? f.field().type_().getText(),
                    this.rangeContext(f.field().type_()),
                    f.field().exp() ? this.expToAST(f.field().exp()) : undefined
                )
            )
        )
        ctx.member_list().forEach(member => {
            if (member.method() && !member.method().STATIC())
                this.addInstanceMethod(typedec, member.method())

            else if (member.constructor_())
                this.addInstanceConstructor(typedec, member.constructor_())
        })
        return typedec
    }

    addInstanceConstructor(typedec: TypeDeclaration, ctx: ConstructorContext): void {
        if (ctx._id.text !== typedec.name) {
            this.errors.push({
                type: StaticErrorType.SyntaxError,
                range: this.rangeToken(ctx._id),
                message: `Constructor name must match class name '${typedec.name}'`
            });
            return;
        }
        if (this.findMethodInType(typedec, "$init")) {
            this.errors.push({
                type: StaticErrorType.SyntaxError,
                range: this.rangeToken(ctx._id),
                message: `Class '${typedec.name}' can only declare one constructor`
            });
            return;
        }

        const params = ctx.params()?.param_list().map(param => {
            const type = this.findType(param.type_());
            return new Declaration(
                this.rangeContext(param),
                param._id.text,
                this.rangeToken(param._id),
                true,
                type ?? param.type_().getText(),
                this.rangeContext(param.type_())
            );
        }) ?? [];
        this.program.procedures.push(new Procedure(
            this.rangeContext(ctx),
            "$init",
            typedec.name,
            this.rangeToken(ctx._id),
            true,
            [new Declaration(undefined, "this", undefined, true, typedec, undefined), ...params],
            PrimitiveType.VOID,
            undefined,
            undefined
        ));
    }

    parseConstructorBody(ctx: ConstructorContext): BlockStatement {
        this.varScope.push({
            block: false,
            variables: new Map<string, Declaration>()
        });
        ctx.params()?.param_list().forEach(param => {
            const type = this.findType(param.type_());
            this.topScope().set(param._id.text, new Declaration(
                this.rangeContext(param),
                param._id.text,
                this.rangeToken(param._id),
                false,
                type ?? param.type_().getText(),
                this.rangeContext(param.type_())
            ));
        });
        const body = ctx.statement_list().flatMap(statement => this.visit(statement));
        this.varScope.pop();
        return new BlockStatement(this.rangeContext(ctx), body);
    }


    visitMethod = (ctx: MethodContext) => {
        this.varScope.push({
            block: false,
            variables: new Map<string, Declaration>()
        })
        ctx.params()?.param_list().forEach(p => {
            let type = this.findType(p.type_())
            this.topScope().set(p._id.text, new Declaration(
                this.rangeContext(p),
                p._id.text,
                this.rangeToken(p._id),
                false,
                type ?? p.type_().getText(),
                this.rangeContext(p.type_())
            ))
        })
        let body: Statement[] = ctx.statement_list().flatMap(s => this.visit(s))
        this.varScope.pop()
        return new BlockStatement(this.rangeTokenTo(ctx.LCURLY().symbol, ctx.RCURLY().symbol), body, this.rangeToken(ctx.RCURLY().symbol))
    }

    visitStmt = (ctx: StatementContext) => {
        const stmt = this.visit(ctx.getChild(0))
        if (stmt instanceof Statement) {
            const comment = this.comments.find(c => c.range.line == stmt.range?.line)
            if (comment)
                stmt.comment = comment.text
        }
        return stmt
    }

    visitBlockStmt = (ctx: BlockStmtContext) => {
        this.varScope.push({
            block: true,
            variables: new Map<string, Declaration>()
        })
        let statements: Statement[] = []
        ctx.statement_list().forEach(stmt => statements.push(this.visit(stmt)))
        this.varScope.pop()
        return new BlockStatement(this.rangeContext(ctx), statements)
    }

    arrayLiteralToAST(ctx: ArrayLiteralContext): ArrayLiteralExpression {
        return new ArrayLiteralExpression(this.rangeContext(ctx),
            ctx.arrayLiteralElement_list().map(element =>
                element.arrayLiteral()
                    ? this.arrayLiteralToAST(element.arrayLiteral()!)
                    : this.expToAST(element.exp()!)
            )
        )
    }

    isJavaKeyword(id: string) {
        return [
            "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const", "continue", "default", "do", "double", "else", "enum", "extends", "false", "final", "finally", "float", "for", "goto", "if", "implements", "import", "instanceof", "int", "interface", "long", "native", "new", "package", "private", "protected", "public", "return", "short", "static", "strictfp", "super", "switch", "synchronized", "this", "throw", "throws", "transient", "true", "try", "void", "volatile", "while"
        ].includes(id)
    }

    checkImmutableAssignment(dec: Declaration, range: Range) {
        if (dec.immutable)
            this.errors.push({
                type: StaticErrorType.ImmutableVariable,
                range,
                message: `Variable ${mark(dec.name)} is immutable, it cannot be reassigned`,
                detail: {
                    related: [dec.typeRange] // TODO highlight final keyword
                }
            })
    }

    visitDeclaration = (ctx: DeclarationContext) => {
        if (last(this.varScope).variables.has(ctx._id.text))
            this.errors.push({
                type: StaticErrorType.DuplicateVariable,
                range: this.rangeToken(ctx._id),
                message: `Another variable named ${mark(ctx._id.text)} is declared previously`,
                detail: {
                    related: [last(this.varScope).variables.get(ctx._id.text)?.nameRange]
                }
            })
        const inferred = ctx.VAR() != null
        const exp = ctx.exp() ? this.expToAST(ctx.exp()) :
            ctx.arrayLiteral() ? this.arrayLiteralToAST(ctx.arrayLiteral()) : undefined
        let type: Type | undefined = inferred ? exp?.type : this.findType(ctx.type_())

        if (inferred && (!exp || !type || type == PrimitiveType.NULL ||
            type instanceof ArrayType && !type.componentType)) {
            this.errors.push({
                type: StaticErrorType.CannotInferType,
                range: this.rangeContext(ctx),
                message: exp
                    ? "Cannot infer a variable type from this initializer"
                    : "A variable declared with 'var' must have an initializer",
                detail: {}
            })
        }

        if (this.isJavaKeyword(ctx._id.text))
            this.errors.push({
                type: StaticErrorType.KeywordUsedAsIdentifier,
                range: this.rangeToken(ctx._id),
                message: `Identifier ${mark(ctx._id.text)} is a Java keyword`,
                detail: {}
            })
        const dec = new Declaration(
            this.rangeContext(ctx),
            ctx._id.text,
            this.rangeToken(ctx._id),
            ctx.FINAL() != null,
            type ?? ctx.type_()?.getText(),
            inferred ? this.rangeTerminal(ctx.VAR()!) : this.rangeContext(ctx.type_()),
            exp
        )
        this.topScope().set(dec.name, dec)
        return dec
    }

    visitAssignment = (ctx: AssignmentContext) => {
        const right = this.expToAST(ctx.exp())
        const dec = this.varLookup(ctx.compId().ID(0).getText(), ctx.compId().ID(0), right)
        this.checkImmutableAssignment(dec, this.rangeContext(ctx))
        const exp = ctx._operator.type === JavaGrammarParser.ASSIGN
            ? right
            : (() => {
                const operator = ctx._operator.text[0]
                const left = new Variable(this.rangeTerminal(ctx.compId().ID(0)), dec)
                const BinaryExpressionClass = operator == '+' ? Addition :
                    operator == '-' ? Subtraction :
                    operator == '*' ? Multiplication :
                    operator == '/' ? Division : Remainder
                return new BinaryExpressionClass(this.rangeContext(ctx), operator, left, right)
            })()

        return new Assignment(
            this.rangeContext(ctx),
            dec,
            exp
        )
    }

    visitArrayAssignment = (ctx: ArrayAssignmentContext) => {
        const target = this.expToAST(ctx._target)
        const index = this.expToAST(ctx._index)
        return new ArrayAssignment(
            this.rangeContext(ctx),
            target,
            index,
            this.expToAST(ctx._expression)
        )
    }

    visitIfElseStmt = (ctx: IfElseStmtContext) =>
        new IfStatement(
            this.rangeContext(ctx.if_()),
            this.expToAST(ctx.if_().exp()),
            this.visit(ctx.if_()._ifcase),
            ctx.if_()._elsecase ? this.visit(ctx.if_()._elsecase) : undefined
        )

    visitWhileStmt = (ctx: WhileStmtContext) =>
        new WhileStatement(
            this.rangeContext(ctx.while_()),
            this.expToAST(ctx.while_().exp()),
            this.visit(ctx.while_().statement()))


    visitForStmt = (ctx: ForStmtContext) => {
        this.varScope.push({
            block: true,
            variables: new Map<string, Declaration>()
        })
        const ret: Statement[] = []
        if (ctx.for_().declaration())
            ret.push(this.visitDeclaration(ctx.for_().declaration()))
        let body = this.visit(ctx.for_()._body)
        if (ctx.for_().forProgress()) {
            const prog = this.visitStmt(ctx.for_().forProgress()) as Statement
            if (body instanceof BlockStatement)
                body.statements.push(prog)
            else {
                body = new BlockStatement(
                    this.rangeContext(ctx.for_()._body),
                    [body, prog]
                )
            }
        }
        const guard = ctx.for_().exp() ?
            this.expToAST(ctx.for_().exp())
            : new BooleanLiteral(this.rangeTerminal(ctx.for_().TERM(1)), true)
        ret.push(new WhileStatement(
            this.rangeContext(ctx.for_()),
            guard,
            body)
        )
        this.varScope.pop()
        return new BlockStatement(
            this.rangeContext(ctx),
            ret
        )
    }

    visitInc = (ctx: IncContext) => {
        if (!(ctx._target instanceof IdExprContext)) {
            this.errors.push({
                message: "Unsupported target: " + ctx.getText(),
                type: StaticErrorType.Unsupported,
                range: this.rangeContext(ctx)
            })
            return new BlockStatement(this.rangeContext(ctx), [])
        }

        const dec = this.varLookup(ctx._target.getText(), ctx._target.ID())
        this.checkImmutableAssignment(dec, this.rangeContext(ctx))
        const inc = new Addition(
            this.rangeContext(ctx),
            "+",
            new Variable(
                this.rangeTerminal(ctx._target.ID()),
                dec
            ),
            new IntLiteral(undefined, 1)
        )
        return new Assignment(this.rangeContext(ctx), dec, inc)
    }

    visitDec = (ctx: DecContext) => {
        if (!(ctx._target instanceof IdExprContext)) {
            this.errors.push({
                message: "Unsupported target: " + ctx.getText(),
                type: StaticErrorType.Unsupported,
                range: this.rangeContext(ctx)
            })
            return new BlockStatement(this.rangeContext(ctx), [])
        }

        const dec = this.varLookup(ctx._target.getText(), ctx._target.ID())
        this.checkImmutableAssignment(dec, this.rangeContext(ctx))
        const inc = new Subtraction(
            this.rangeContext(ctx),
            "-",
            new Variable(
                this.rangeTerminal(ctx._target.ID()),
                dec
            ),
            new IntLiteral(undefined, 1)
        )
        return new Assignment(this.rangeContext(ctx), dec, inc)
    }

    visitBreak = (ctx: BreakContext) =>
        new BreakStatement(this.rangeContext(ctx))

    visitAssertStmt = (ctx: AssertStmtContext) =>
        new AssertStatement(
            this.rangeContext(ctx),
            this.expToAST(ctx._expression),
            ctx._detail ? this.expToAST(ctx._detail) : undefined
        )

    visitReturn = (ctx: ReturnContext) =>
        new ReturnStatement(
            this.rangeContext(ctx),
            ctx._expression ? this.expToAST(ctx._expression) : undefined
        )

    visitCall = (ctx: CallContext) =>
        new CallStatement(
            this.rangeContext(ctx),
            this.handleCall(ctx)
        )

    visitInstanceCallStatement = (ctx: InstanceCallStatementContext) =>
        new CallStatement(
            this.rangeContext(ctx),
            this.handleInstanceCall(ctx, ctx.exp(), ctx.call())
        )

    expToAST(ctx: ExpContext):
        Expression {
        if (ctx instanceof BracketsExprContext) {
            return this.expToAST(ctx.exp())
        } else if (ctx instanceof CastExprContext) {
            return new CastExpression(
                this.rangeContext(ctx),
                ctx._castType.text == "int" ? PrimitiveType.INT :
                    ctx._castType.text == "char" ? PrimitiveType.CHAR : PrimitiveType.DOUBLE,
                this.expToAST(ctx._target)
            )
        } else if (ctx instanceof IdExprContext) {
            const dec = this.varLookup(ctx.getText(), ctx.ID())
            return new Variable(this.rangeContext(ctx), dec)
        } else if (ctx instanceof IntExprContext)
            return new IntLiteral(
                this.rangeContext(ctx),
                Number(ctx.INT().getText())
            )

        else if (ctx instanceof DoubleExprContext)
            return new DoubleLiteral(
                this.rangeContext(ctx),
                Number(ctx.DOUBLE().getText())
            )

        else if (ctx instanceof BoolExprContext)
            return new BooleanLiteral(
                this.rangeContext(ctx),
                ctx.BOOLEAN().getText() == "true"
            )

        else if (ctx instanceof CharExprContext)
            return new CharLiteral(
                this.rangeContext(ctx),
                ctx.CHAR().getText().charCodeAt(1)
            )

        else if (ctx instanceof StringExprContext)
            return new StringLiteral(
                this.rangeContext(ctx),
                ctx.STRING().getText().substring(1, ctx.STRING().getText().length - 1)
            )

        else if (ctx instanceof NullExprContext)
            return new NullLiteral(this.rangeContext(ctx))

        else if (ctx instanceof UnaryOpContext) {
            const expression = this.expToAST(ctx._target)
            return ctx.uop().getText() == "-"
                ? new Negation(this.rangeContext(ctx), expression)
                : new LogicalNot(this.rangeContext(ctx), expression)
        }

        else if (ctx instanceof BinaryOpAddContext) {
            const left = this.expToAST(ctx._left)
            const right = this.expToAST(ctx._right)
            if (left.type == PrimitiveType.STRING || right.type == PrimitiveType.STRING) {
                return new CallExpression(this.rangeContext(ctx), stringConcat, undefined, [left, right], true)
            }
            const operator = ctx.bopAdd().getText()
            const BinaryExpressionClass = operator == '+' ? Addition : Subtraction
            return new BinaryExpressionClass(this.rangeContext(ctx), operator, left, right)
        } else if (ctx instanceof BinaryOpMulContext) {
            const operator = ctx.bopMul().getText()
            const left = this.expToAST(ctx._left)
            const right = this.expToAST(ctx._right)
            const BinaryExpressionClass = operator == '*' ? Multiplication :
                operator == '/' ? Division : Remainder
            return new BinaryExpressionClass(this.rangeContext(ctx), operator, left, right)
        }

        else if (ctx instanceof BinaryOpRelContext) {
            const operator = ctx.bopRel().getText()
            const left = this.expToAST(ctx._left)
            const right = this.expToAST(ctx._right)
            const BinaryExpressionClass = operator == '==' ? Equality :
                operator == '!=' ? Inequality :
                operator == '<' ? LessThan :
                operator == '<=' ? LessThanOrEqual :
                operator == '>' ? GreaterThan : GreaterThanOrEqual
            return new BinaryExpressionClass(this.rangeContext(ctx), operator, left, right)
        }

        else if (ctx instanceof AndExprContext)
            return new Conjunction(
                this.rangeContext(ctx),
                "&&",
                this.expToAST(ctx._left),
                this.expToAST(ctx._right)
            )

        else if (ctx instanceof OrExprContext)
            return new Disjunction(
                this.rangeContext(ctx),
                "||",
                this.expToAST(ctx._left),
                this.expToAST(ctx._right)
            )

        else if (ctx instanceof XorExprContext)
            return new Xor(
                this.rangeContext(ctx),
                "^",
                this.expToAST(ctx._left),
                this.expToAST(ctx._right)
            )

        else if (ctx instanceof ConditionalExprContext)
            return new ConditionalExpression(
                this.rangeContext(ctx),
                this.expToAST(ctx._condition),
                this.expToAST(ctx._trueCase),
                this.expToAST(ctx._falseCase)
            )

        else if (ctx instanceof ArrayAllocExprContext) {
            const typeName = ctx._typeName.text
            let type: Type | undefined = this.program.findSingleType(typeName)
            return new ArrayAllocationExpression(
                this.rangeContext(ctx),
                type ?? typeName,
                ctx.dimensions().exp_list().map(dimension => this.expToAST(dimension))
            )
        } else if (ctx instanceof ArrayExprContext)
            return new ArrayElementExpression(
                this.rangeContext(ctx),
                this.expToAST(ctx._target),
                this.expToAST(ctx._index),
            )

        else if (ctx instanceof CallExprContext)
            return this.handleCall(ctx.call());

        else if (ctx instanceof ObjectAllocExprContext)
            return this.handleNewCall(ctx);

        else if (ctx instanceof FieldExprContext) {
            const target = this.expToAST(ctx._target)
            if (ctx._fieldId.text == "length" && target.type instanceof ArrayType)
                return new ArrayLengthExpression(this.rangeContext(ctx), target)
            return new FieldAccessExpression(
                this.rangeContext(ctx),
                target,
                ctx._fieldId.text,
                this.rangeToken(ctx._fieldId)
            )
        } else if (ctx instanceof InstanceCallExprContext) {
            return this.handleInstanceCall(ctx, ctx.exp(), ctx.call());
        } else {
            this.errors.push({
                message: "Invalid expression: " + this.streamText(ctx),
                type: StaticErrorType.Unsupported,
                range: this.rangeContext(ctx),
                detail: "AST-exp2AST"
            })
            return new NullLiteral(this.rangeContext(ctx))
        }
    }

    // for parsing calls from the interpreter
    visitExpLiteral = (ctx: ExpLiteralContext): Expression | undefined => {
        try {
            return handleExpLiteral(this.program, ctx);
        } catch (err) {
            this.errors.push(err as StaticError)
        }
    }

    private findMethodInType(type: Type, methodName: string):
        Procedure | undefined {
        return this.program.procedures.find(p => p.instance && p.name == methodName && p.parameters.length > 0 && p.parameters[0].type == type)
    }

    private handleInstanceCall(ctx: ParserRuleContext, expCtx: ExpContext, callCtx: CallContext) {
        if (expCtx instanceof IdExprContext && !this.varLookupNoError(expCtx.ID().getText(), expCtx.ID())) {
            const args = callCtx._args ? callCtx._args.exp_list().map(e => this.expToAST(e)) : []
            const namespace = expCtx.ID().getText()
            if (!this.program.namespaceExists(namespace)) {
                this.errors.push({
                    message: `No type named ${mark(namespace)} found`,
                    type: StaticErrorType.TypeNotFound,
                    range: this.rangeToken(expCtx.ID().symbol),
                })
                return new CallExpression(
                    this.rangeContext(ctx),
                    undefined,
                    this.rangeToken(callCtx._id),
                    args,
                    false
                )
            } else {
                let proc = this.program.findProcedure(callCtx._id.text, namespace, false)
                if (!proc) {
                    const similar = this.program.procedures.filter(p => p.namespace == namespace && similarIds(p.name, callCtx._id.text))
                    this.errors.push({
                        message: `No static method named ${mark(callCtx._id.text)} found in type ${mark(namespace)}`,
                        type: StaticErrorType.MethodNotFound,
                        range: this.rangeToken(callCtx._id),
                        detail: {
                            hint: similar.length > 0 ? "Do you mean " + Array.from(new Set(similar.map(p => mark(p.namespace + "." + p.name)))).join(", ") + "?" : undefined
                        }
                    })
                    return new CallExpression(this.rangeContext(ctx), undefined, this.rangeToken(callCtx._id), args, true)
                }
                this.checkArgs(callCtx.expList()?.exp_list() ?? [callCtx], args, proc);
                return new CallExpression(
                    this.rangeContext(ctx),
                    proc,
                    this.rangeToken(callCtx._id),
                    args,
                    false
                )
            }
        } else {
            const target = this.expToAST(expCtx)
            if (!(target instanceof Variable || target instanceof NewObjectExpression)) {
                this.errors.push({
                    message: "Unsupported target: " + expCtx.getText(),
                    type: StaticErrorType.Unsupported,
                    range: this.rangeContext(expCtx)
                })
                const args = [target].concat(callCtx._args ? callCtx._args.exp_list().map(e => this.expToAST(e)) : [])
                return new CallExpression(this.rangeContext(ctx), undefined, this.rangeToken(callCtx._id), args, true)
            }

            const args = [this.expToAST(expCtx)].concat(callCtx._args ? callCtx._args.exp_list().map(e => this.expToAST(e)) : [])

            let proc: Procedure | undefined = undefined

            if (target.type instanceof TypeDeclaration || target.type == PrimitiveType.STRING)
                proc = this.findMethodInType(target.type, callCtx._id.text)
            else {
                this.errors.push({
                    message: "Unsupported target: " + expCtx.getText(),
                    type: StaticErrorType.Unsupported,
                    range: this.rangeContext(expCtx)
                })
                return new CallExpression(this.rangeContext(ctx), undefined, this.rangeToken(callCtx._id), args, true)
            }

            if (!proc) {
                const similar = this.program.procedures.filter(p => p.instance && p.parameters[0].type == target.type && similarIds(p.name, callCtx._id.text))
                this.errors.push({
                    message: `No method named ${mark(callCtx._id.text)} found for type ${markType(target.type)}`,
                    type: StaticErrorType.MethodNotFound,
                    range: this.rangeToken(callCtx._id),
                    detail: {
                        related: target instanceof Variable ? [target.declaration.typeRange] : [],
                        hint: "Do you mean " + similar.map(p => mark(p.name)).join(", ") + "?"
                    }
                })
                return new CallExpression(this.rangeContext(ctx), undefined, this.rangeToken(callCtx._id), args, true)
            }


            this.checkArgs(callCtx.expList()?.exp_list() ?? [callCtx], args, proc);

            return new CallExpression(
                this.rangeContext(ctx),
                proc,
                this.rangeToken(callCtx._id),
                args,
                true
            )
        }
    }

    private handleNewCall(ctx: ObjectAllocExprContext) {
        const type = this.program.findSingleType(ctx.newCall()._typeName.text)
        const args = ctx.newCall()._args ? ctx.newCall()._args.exp_list().map(e => this.expToAST(e)) : [];
        if (type instanceof TypeDeclaration && !type.isRecord) {
            const constructor = this.findMethodInType(type, "$init");
            if (constructor)
                this.checkArgs(ctx.newCall()?.expList()?.exp_list() ?? [ctx.newCall()], args, constructor, 1);
            else if (args.length > 0) {

                // TODO to AST
                this.errors.push({
                    message: `Class ${markType(type)} has no constructor accepting arguments`,
                    type: StaticErrorType.NumberArgumentsMismatch,
                    range: this.rangeContext(ctx)
                });
            }
        }
        return new NewObjectExpression(
            this.rangeContext(ctx),
            type,
            this.rangeToken(ctx.newCall()._typeName),
            args
        )
    }

    private handleCall(ctx: CallContext) {
        let args = ctx._args ? ctx._args.exp_list().map(e => this.expToAST(e)) : []
        let proc = this.program.findProcedure(ctx._id.text, this.typeContext?.name, false)
        if(!proc)
            proc = this.program.findProcedure(ctx._id.text, undefined, false)

        if (!proc) {
            const similar = this.program.procedures.filter(p => p.name == ctx._id.text && p.namespace)
            const uniqueNames = [...new Set(similar.map(p => p.namespace + "." + p.name))]
            this.errors.push({
                message: `No method named ${mark(ctx._id.text)} found`,
                type: StaticErrorType.MethodNotFound,
                range: this.rangeToken(ctx._id),
                detail: {
                    hint: similar.length > 0 ? "Do you mean " + uniqueNames.join(", ") + "?" : undefined
                }
            })
            return new CallExpression(
                this.rangeContext(ctx),
                proc,
                this.rangeToken(ctx._id),
                args,
                false
            )
        }
        if (proc.instance)
            args.unshift(new Variable(this.rangeContext(ctx), new Declaration(undefined, "this", undefined, true, proc.parameters[0].type, undefined)))
        this.checkArgs(ctx.expList()?.exp_list() ?? [ctx], args, proc)
        return new CallExpression(
            this.rangeContext(ctx),
            proc,
            this.rangeToken(ctx._id),
            args,
            false
        )
    }


    // TODO to AST?
    private checkArgs(ctx: ParserRuleContext[], args: Expression[], proc: Procedure, parameterOffset = 0) {
        const expectedCount = proc.parameters.length - parameterOffset;
        if (expectedCount != args.length) {
            this.errors.push({
                message: "Method " + mark(proc.name) + " expects " + expectedCount + " arguments (not " + args.length + ")",
                type: StaticErrorType.NumberArgumentsMismatch,
                range: args.length == 0 ? this.rangeTokenTo(ctx[0].getToken(JavaGrammarParser.LPAREN, 0).symbol,
                    ctx[0].getToken(JavaGrammarParser.RPAREN, 0).symbol) : this.rangeContextTo(ctx[0], ctx[ctx.length - 1]),
                detail: {
                    related: [...proc.parameters.slice(parameterOffset).map(p => p.typeRange).filter(p => p != undefined)]
                }
            })
            return
        }

        args.forEach((arg, index) => {
            const parameter = proc.parameters[index + parameterOffset];
            if (parameter.type instanceof ArrayType && arg instanceof ArrayLiteralExpression && arg.getChildren().length == 0)
                arg.type = parameter.type;

            if (!typeCompatibleWith(arg.type, parameter.type))
                this.errors.push({
                    message: "The " + this.toWordOrder(index) + " parameter of method " + mark(proc.name) + " is of type " + markType(parameter.type) + " (not " + markType(arg.type) + ")",
                    type: StaticErrorType.ArgumentTypesMismatch,
                    range: this.rangeContext(ctx[index]),
                    detail: {
                        related: [parameter.typeRange]
                    }
                })
        })
    }

    private toWordOrder(n: number) {
        switch (n) {
            case 0:
                return "first"
            case 1:
                return "second"
            case 2:
                return "third"
            case 3:
                return "forth"
            case 4:
                return "fifth"
            case 5:
                return "sixth"
            default:
                return n + "th"
        }
    }
}

function handleExpLiteral(program: Program, ctx: ExpLiteralContext): Expression {
    if (ctx instanceof IntLiteralContext)
        return new IntLiteral(
            rangeContext(ctx),
            Number((ctx.MINUS() ? "-" : "") + ctx.INT().getText())
        )
    else if (ctx instanceof DoubleLiteralContext)
        return new DoubleLiteral(
            rangeContext(ctx),
            Number((ctx.MINUS() ? "-" : "") + ctx.DOUBLE().getText())
        )

    else if (ctx instanceof BoolLiteralContext)
        return new BooleanLiteral(
            rangeContext(ctx),
            ctx.BOOLEAN().getText() == "true"
        )

    else if (ctx instanceof CharLiteralContext)
        return new CharLiteral(
            rangeContext(ctx),
            ctx.CHAR().getText().charCodeAt(1)
        )

    else if (ctx instanceof StringLiteralContext)
        return new StringLiteral(
            rangeContext(ctx),
            ctx.STRING().getText().substring(1, ctx.STRING().getText().length - 1)
        )

    else if (ctx instanceof NullLiteralContext)
        return new NullLiteral(rangeContext(ctx))

    else if (ctx instanceof ArrayLiteralBracketsContext) {
        return new ArrayLiteralExpression(
            rangeContext(ctx),
            ctx._elements?.expLiteral_list()?.map(e => handleExpLiteral(program, e)) ?? []
        )
    } else if (ctx instanceof CallLiteralContext) {
        let proc = program.findProcedure(ctx._id.text, undefined, false)

        const namespaces = program.getNamespaces()
        if(!proc && namespaces.length == 1)
            proc = program.findProcedure(ctx._id.text, namespaces[0], false)

        if (proc) {
            let args = ctx._args ? ctx._args.expLiteral_list().map(a => handleExpLiteral(program, a)) : []
            const err = checkArgs(ctx.expLiteralList()?.expLiteral_list() ?? [ctx], args, proc)
            if (err)
                throw err
            return new CallExpression(
                rangeContext(ctx),
                proc,
                rangeToken(ctx._id),
                args,
                false
            )
        } else {
            const possible = program.procedures.filter(p => !p.instance && p.isExtension())
            throw {
                message: `No method named ${mark(ctx._id.text)} found`,
                type: StaticErrorType.MethodNotFound,
                range: rangeToken(ctx._id),
                detail: {
                    related: program.procedures.map(p => p.nameRange),
                    hint: program.procedures.length == 0 ? undefined : "Do you mean " + possible.map(p => mark(p.name)).join(", ") + "?"
                }
            }
        }
    } else if (ctx instanceof InstanceCallLiteralContext) {
        const proc = program.procedures.find(p => p.name == ctx._id.text) // TODO review instancecall literal
        if (proc) {
            let instance = handleExpLiteral(program, ctx.expLiteral());
            let args = ctx._args ? [instance, ...ctx._args.expLiteral_list().map(a => handleExpLiteral(program, a))] : [instance]
            const err = checkArgs(ctx.expLiteralList()?.expLiteral_list() ?? [ctx], args, proc)
            if (err)
                throw err
            return new CallExpression(rangeContext(ctx), proc, rangeToken(ctx._id), args, true)
        } else {
            throw {
                message: "Instance call not supported here",
                type: StaticErrorType.Unsupported,
                range: rangeContext(ctx)
            }
        }
    } else if (ctx instanceof ModuleCallLiteralContext) {
        if (!program.namespaceExists(ctx._moduleId.text))
            throw {
                message: `No class named ${mark(ctx._moduleId.text)} found`,
                type: StaticErrorType.TypeNotFound,
                range: rangeToken(ctx._moduleId)
            }
        let args = ctx._args ? ctx._args.expLiteral_list().map(a => handleExpLiteral(program, a)) : []
        const proc = program.findProcedure(ctx._id.text, ctx._moduleId.text, false, args.map(arg => arg.type))
        if (proc) {
            const err = checkArgs(ctx.expLiteralList()?.expLiteral_list() ?? [ctx], args, proc)
            if (err)
                throw err
            return new CallExpression(rangeContext(ctx), proc, rangeToken(ctx._id), args, true)
        } else {
            throw {
                message: `Method ${ctx._id.text} not found in type ${mark(ctx._moduleId.text)}`,
                type: StaticErrorType.MethodNotFound,
                range: rangeContext(ctx)
            }
        }
    } else if (ctx instanceof NewCallLiteralContext) {
        const typeId = ctx.ID().getText()
        const type = program.findSingleType(typeId)
        const args = ctx._args ? ctx._args.expLiteral_list().map(
            e => handleExpLiteral(program, e)
        ) : []
        // TODO n args check + type
        return new NewObjectExpression(rangeContext(ctx), type, rangeToken(ctx.ID().symbol), args)
    } else {
        throw {
            message: "Invalid expression",
            type: StaticErrorType.Unsupported,
            range: rangeContext(ctx)
        }
    }
}

function rangeContext(ctx: ParserRuleContext): Range {
    const start = ctx.start.start;
    const end = (ctx.stop?.stop ?? start) + 1; // Handle cases where _stop might be undefined
    return new Range(
        start,
        end,
        ctx.start.line,
        ctx.start.column,
        ctx.getText()
    )
}

function rangeContextTo(from: ParserRuleContext, to: ParserRuleContext): Range {
    const start = from.start.start;
    const end = (to.stop?.stop || start) + 1; // Handle cases where _stop might be undefined
    return new Range(
        start,
        end,
        from.start.line,
        to.start.column,
        from.getText() + "..." + to.getText()
    );
}

function rangeToken(token: Token): Range {
    return new Range(
        token.start,
        token.stop + 1,
        token.line,
        token.column,
        token.text
    );
}

function rangeTokenTo(from: Token, to: Token): Range {
    return new Range(
        from.start,
        to.stop + 1,
        from.line,
        to.column,
        from.text + "..." + to.text
    );
}

// TODO unify with checkArgs in AntlrToAST
function checkArgs(ctx: ParserRuleContext[], args: Expression[], proc: Procedure, parameterOffset = 0): StaticError | undefined {
    function toWordOrder(n: number) {
        switch (n) {
            case 0:
                return "first"
            case 1:
                return "second"
            case 2:
                return "third"
            case 3:
                return "forth"
            case 4:
                return "fifth"
            case 5:
                return "sixth"
            default:
                return n + "th"
        }
    }

    const expectedCount = proc.parameters.length - parameterOffset;
    if (expectedCount != args.length)
        return {
            message: "Method " + mark(proc.name) + " expects " + expectedCount + " arguments (not " + args.length + ")",
            type: StaticErrorType.NumberArgumentsMismatch,
            range: args.length == 0 ? rangeTokenTo(ctx[0].getToken(JavaGrammarParser.LPAREN, 0).symbol,
                ctx[0].getToken(JavaGrammarParser.RPAREN, 0).symbol) : rangeContextTo(ctx[0], ctx[ctx.length - 1]),
            detail: {
                related: [...proc.parameters.slice(parameterOffset).map(p => p.typeRange)]
            }
        }

    for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        const parameter = proc.parameters[index + parameterOffset];
        if (parameter.type instanceof ArrayType && arg instanceof ArrayLiteralExpression &&
            arg.getChildren().every(e => e instanceof ArrayLiteralExpression && e.isEmpty()))
            arg.type = parameter.type;

        else if(parameter.type instanceof ArrayType && (parameter.type as ArrayType).componentType == PrimitiveType.DOUBLE && arg.type instanceof ArrayType && (arg.type as ArrayType).componentType == PrimitiveType.INT)
            arg.type = parameter.type

        if (!typeCompatibleWith(arg.type, parameter.type))
            return {
                message: "The " + toWordOrder(index) + " parameter of method " + mark(proc.name) + " is of type " + markType(parameter.type) + " (not " + markType(arg.type) + ")",
                type: StaticErrorType.ArgumentTypesMismatch,
                range: rangeContext(ctx[index]),
                detail: {
                    related: [parameter.typeRange]
                }
            }
    }
}

function getJavaCode(program: Program): string {
    if (program.block)
        return program.block.statements.map(statement => renderStatement(statement)).join("\n")

    const typeDeclarations = program.typeDeclarations.map(type => renderTypeDeclaration(program, type))
    const procedures = program.procedures
        .filter(procedure => !procedure.instance && !procedure.foreignCode)
        .map(procedure => renderProcedure(procedure, false))

    return [...typeDeclarations, ...procedures].join("\n\n")
}

function renderType(type: Type | undefined): string {
    return typeName(type) ?? "Object"
}

function renderTypeDeclaration(program: Program, type: TypeDeclaration): string {
    const methods = program.procedures.filter(procedure =>
        procedure.instance && procedure.parameters[0]?.type === type
    )
    if (type.isRecord) {
        const fields = type.fields.map(field => `${renderType(field.type)} ${field.name}`).join(", ")
        const recordMethods = methods.filter(method => !isRecordAccessor(method, type.fields))
        const body = recordMethods.map(method => renderProcedure(method, true, 1)).join("\n\n")
        return `record ${type.name}(${fields}) {${body ? `\n${body}\n` : ""}}`
    }

    const members = [
        ...type.fields.map(field => `${renderIndent(1)}${renderDeclaration(field)};`),
        ...methods.map(method => renderProcedure(method, true, 1))
    ]
    return `class ${type.name} {${members.length ? `\n${members.join("\n\n")}\n` : ""}}`
}

function isRecordAccessor(procedure: Procedure, fields: Declaration[]): boolean {
    const field = fields.find(candidate => candidate.name === procedure.name)
    if (!field || procedure.parameters.length !== 1 || procedure.body?.statements.length !== 1)
        return false

    const statement = procedure.body.statements[0]
    return statement instanceof ReturnStatement &&
        statement.expression instanceof Variable &&
        statement.expression.declaration === field
}

function renderProcedure(procedure: Procedure, instance: boolean, indent = 0): string {
    const parameters = procedure.parameters
        .slice(instance ? 1 : 0)
        .map(parameter => `${renderType(parameter.type)} ${parameter.name}`)
        .join(", ")
    const returnType = procedure.returnType ? renderType(procedure.returnType) : "void"
    const body = procedure.body?.statements.map(statement => renderStatement(statement, indent + 1)).join("\n") ?? ""
    const prefix = renderIndent(indent)
    return `${prefix}${returnType} ${procedure.name}(${parameters}) {${body ? `\n${body}\n${prefix}` : ""}}`
}

function renderDeclaration(declaration: Declaration): string {
    const initializer = declaration.initializer ? ` = ${renderExpression(declaration.initializer)}` : ""
    return `${renderType(declaration.type)} ${declaration.name}${initializer}`
}

function renderStatement(statement: Statement, indent = 0): string {
    const prefix = renderIndent(indent)
    let code: string
    if (statement instanceof Declaration)
        code = `${prefix}${renderDeclaration(statement)};`
    else if (statement instanceof Assignment)
        code = `${prefix}${statement.variable.name} = ${renderExpression(statement.expression)};`
    else if (statement instanceof ArrayAssignment)
        code = `${prefix}${renderExpression(statement.target)}[${renderExpression(statement.index)}] = ${renderExpression(statement.expression)};`
    else if (statement instanceof BlockStatement) {
        const body = statement.statements.map(child => renderStatement(child, indent + 1)).join("\n")
        code = `${prefix}{${body ? `\n${body}\n${prefix}` : ""}}`
    } else if (statement instanceof IfStatement) {
        const thenBranch = renderBranch(statement.thenBranch, indent)
        const elseBranch = statement.elseBranch ? ` else ${renderBranch(statement.elseBranch, indent)}` : ""
        code = `${prefix}if (${renderExpression(statement.guard)}) ${thenBranch}${elseBranch}`
    } else if (statement instanceof WhileStatement)
        code = `${prefix}while (${renderExpression(statement.guard)}) ${renderBranch(statement.body, indent)}`
    else if (statement instanceof BreakStatement)
        code = `${prefix}break;`
    else if (statement instanceof AssertStatement)
        code = `${prefix}assert ${renderExpression(statement.condition)}${statement.detail ? ` : ${renderExpression(statement.detail)}` : ""};`
    else if (statement instanceof ReturnStatement)
        code = `${prefix}return${statement.expression ? ` ${renderExpression(statement.expression)}` : ""};`
    else if (statement instanceof CallStatement)
        code = `${prefix}${renderExpression(statement.expression)};`
    else
        throw new Error(`Unsupported statement: ${statement.constructor.name}`)

    return statement.comment ? `${prefix}// ${statement.comment}\n${code}` : code
}

function renderBranch(statement: Statement, indent: number): string {
    if (statement instanceof BlockStatement)
        return renderStatement(statement, indent).trimStart()
    const inner = renderStatement(statement, indent + 1)
    return `{\n${inner}\n${renderIndent(indent)}}`
}

function renderExpression(expression: Expression): string {
    if (expression instanceof IntLiteral || expression instanceof DoubleLiteral)
        return String(expression.value)
    if (expression instanceof BooleanLiteral)
        return String(expression.value)
    if (expression instanceof StringLiteral) {
        const source = expression.range?.text
        if (source?.startsWith('"') && source.endsWith('"'))
            return source
        return JSON.stringify(expression.value)
    }
    if (expression instanceof NullLiteral)
        return "null"
    if (expression instanceof Variable)
        return expression.declaration.name
    if (expression instanceof ConditionalExpression)
        return `(${renderExpression(expression.condition)} ? ${renderExpression(expression.trueCase)} : ${renderExpression(expression.falseCase)})`
    if (expression instanceof CastExpression)
        return `(${expression.castType}) ${renderExpression(expression.expression)}`
    if (expression instanceof UnaryExpression)
        return `(${expression.operator}${renderExpression(expression.expression)})`
    if (expression instanceof ArithmeticExpression ||
        expression instanceof RelationalExpression ||
        expression instanceof LogicalExpression)
        if (expression.parent && expression.parent instanceof Expression)
            return `(${renderExpression(expression.left)} ${expression.operator} ${renderExpression(expression.right)})`
        else
            return `${renderExpression(expression.left)} ${expression.operator} ${renderExpression(expression.right)}`
    if (expression instanceof ArrayLiteralExpression)
        return `{${expression.elements.map(renderExpression).join(", ")}}`
    if (expression instanceof ArrayAllocationExpression)
        return `new ${renderType(expression.componentType)}${expression.dimensions.map(dimension => `[${renderExpression(dimension)}]`).join("")}`
    if (expression instanceof ArrayElementExpression)
        return `${renderExpression(expression.target)}[${renderExpression(expression.index)}]`
    if (expression instanceof ArrayLengthExpression)
        return `${renderExpression(expression.target)}.length`
    if (expression instanceof CallExpression) {
        const args = expression.instanceCall ? expression.args.slice(1) : expression.args
        const receiver = expression.instanceCall && expression.args[0]
            ? `${renderExpression(expression.args[0])}.`
            : expression.procedure instanceof Procedure && expression.procedure.namespace
                ? `${expression.procedure.namespace}.`
                : ""
        return `${receiver}${expression.procedure instanceof Procedure ? expression.procedure?.name : expression.procedure}(${args.map(renderExpression).join(", ")})`
    }
    if (expression instanceof NewObjectExpression)
        return `new ${typeName(expression.type)}(${expression.args.map(renderExpression).join(", ")})`
    if (expression instanceof FieldAccessExpression)
        return `${renderExpression(expression.target)}.${expression.fieldName}`

    throw new Error(`Unsupported expression: ${expression.constructor.name}`)
}

function renderIndent(indent: number): string {
    return "    ".repeat(indent)
}

let stringConcat: Procedure | undefined

function addStringExtensions(compiler: Compiler) {
    compiler.addExtensionProcedure(new ExtensionProcedure("length", PrimitiveType.STRING, [PrimitiveType.STRING], PrimitiveType.INT, args => {
        return {
            evaluation: args[0].evaluation.length,
            materialization: undefined
        }
    }, true))
    compiler.addExtensionProcedure(new ExtensionProcedure("isEmpty", PrimitiveType.STRING, [PrimitiveType.STRING], PrimitiveType.BOOLEAN, args => {
        return {
            evaluation: args[0].evaluation === "",
            materialization: undefined
        }
    }, true))
    compiler.addExtensionProcedure(new ExtensionProcedure("charAt", PrimitiveType.STRING, [PrimitiveType.STRING, PrimitiveType.INT], PrimitiveType.CHAR, args => {
        return {
            evaluation: args[0].evaluation.charCodeAt(args[1].evaluation),
            materialization: `'${String.fromCharCode(args[0].evaluation.charCodeAt(args[1].evaluation))}'`
        }
    }, true))
    compiler.addExtensionProcedure(new ExtensionProcedure("equals", PrimitiveType.STRING, [PrimitiveType.STRING, PrimitiveType.ANY], PrimitiveType.BOOLEAN, args => ({
        evaluation: args[0].evaluation === args[1].evaluation,
        materialization: undefined
    }), true))
    compiler.addExtensionProcedure(new ExtensionProcedure("getChars", PrimitiveType.STRING, [PrimitiveType.STRING, PrimitiveType.INT, PrimitiveType.INT, new ArrayType(PrimitiveType.CHAR), PrimitiveType.INT], PrimitiveType.VOID, args => {
        const source = args[0].evaluation
        const destination = args[3].evaluation
        for (let i = args[1].evaluation; i < args[2].evaluation; i++)
            destination[args[4].evaluation + i - args[1].evaluation] = source.charCodeAt(i)
        return {
            evaluation: undefined,
            materialization: undefined
        }
    }, true))
    compiler.addExtensionProcedure(new ExtensionProcedure("toCharArray", PrimitiveType.STRING, [PrimitiveType.STRING], new ArrayType(PrimitiveType.CHAR), args => ({
        evaluation: Array.from(args[0].evaluation, (character: string) => character.charCodeAt(0)),
        materialization: undefined
    }), true))
    stringConcat = compiler.addExtensionProcedure(new ExtensionProcedure("concat", PrimitiveType.STRING, [PrimitiveType.STRING, PrimitiveType.STRING], PrimitiveType.STRING, args => {
        return {
            evaluation: args[0].evaluation + args[1].evaluation,
            materialization: `'${args[0].evaluation + args[1].evaluation}'`
        }
    }, true))
    compiler.addExtensionProcedure(new ExtensionProcedure("substring", PrimitiveType.STRING, [PrimitiveType.STRING, PrimitiveType.INT, PrimitiveType.INT], PrimitiveType.STRING, args => {
        return {
            evaluation: args[0].evaluation.substring(args[1].evaluation, args[2].evaluation),
            materialization: `'${args[0].evaluation.substring(args[1].evaluation, args[2].evaluation)}'`
        }
    }, true))
}

function addMathExtensions(compiler: Compiler) {
    compiler.addExtensionProcedure(new ExtensionProcedure("min", "Math", [PrimitiveType.INT, PrimitiveType.INT], PrimitiveType.INT, args => ({
        evaluation: Math.min(args[0].evaluation, args[1].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("min", "Math", [PrimitiveType.DOUBLE, PrimitiveType.DOUBLE], PrimitiveType.DOUBLE, args => ({
        evaluation: Math.min(args[0].evaluation, args[1].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("max", "Math", [PrimitiveType.INT, PrimitiveType.INT], PrimitiveType.INT, args => ({
        evaluation: Math.max(args[0].evaluation, args[1].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("max", "Math", [PrimitiveType.DOUBLE, PrimitiveType.DOUBLE], PrimitiveType.DOUBLE, args => ({
        evaluation: Math.max(args[0].evaluation, args[1].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("sqrt", "Math", [PrimitiveType.DOUBLE], PrimitiveType.DOUBLE, args => ({
        evaluation: Math.sqrt(args[0].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("floor", "Math", [PrimitiveType.DOUBLE], PrimitiveType.DOUBLE, args => ({
        evaluation: Math.floor(args[0].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("pow", "Math", [PrimitiveType.DOUBLE, PrimitiveType.DOUBLE], PrimitiveType.DOUBLE, args => ({
        evaluation: Math.pow(args[0].evaluation, args[1].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("random", "Math", [], PrimitiveType.DOUBLE, () => ({
        evaluation: Math.random(),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("round", "Math", [PrimitiveType.DOUBLE], PrimitiveType.INT, args => ({
        evaluation: Math.round(args[0].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("abs", "Math", [PrimitiveType.INT], PrimitiveType.INT, args => ({
        evaluation: Math.abs(args[0].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("abs", "Math", [PrimitiveType.DOUBLE], PrimitiveType.DOUBLE, args => ({
        evaluation: Math.abs(args[0].evaluation),
        materialization: undefined
    })))
}

function addParsingUtils(compiler: Compiler) {
    compiler.addExtensionProcedure(new ExtensionProcedure("parseInt", "Integer", [PrimitiveType.STRING], PrimitiveType.INT, args => ({
        evaluation: Number.parseInt(args[0].evaluation),
        materialization: undefined
    })))
    compiler.addExtensionProcedure(new ExtensionProcedure("parseDouble", "Double", [PrimitiveType.STRING], PrimitiveType.DOUBLE, args => ({
        evaluation: Number.parseFloat(args[0].evaluation),
        materialization: undefined
    })))
}