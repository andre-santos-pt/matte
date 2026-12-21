grammar JavaGrammar;

@lexer::header {
import {isTokenFlagEnabled} from "../MatteErrorListener";
}

unit: ((class | record | method)+ | script) EOF ;

script: statement+ ;

class: CLASS id=ID LCURLY member* RCURLY;

member: method | field | constructor;

constructor: id=ID LPAREN params? RPAREN LCURLY statement* RCURLY;

record: RECORD id=ID LPAREN params RPAREN LCURLY method* RCURLY;

field: FINAL? type id=ID (ASSIGN expression=exp)? TERM;

method: STATIC? type id=ID LPAREN params? RPAREN LCURLY statement* RCURLY ;

params: param (COMMA param)*;

param: type id=ID;

type: id=(ID|INT_TYPE|DOUBLE_TYPE|CHAR_TYPE) arrayDim*;

arrayDim: LBRACK RBRACK;

statement:
LCURLY statement* RCURLY  #BlockStmt
| if                     #IfElseStmt
| while                    #WhileStmt
| for                       #ForStmt
| ((declaration | assignment | arrayAssignment | inc | dec | return | break | call | instanceCallStatement | assertStmt) TERM) #Stmt
//| nop
;

assertStmt: ASSERT expression=exp (COLON detail=exp)?;


if: IF ((LPAREN expression=exp? RPAREN)|expression=exp) ifcase=statement (ELSE elsecase=statement)?;

while: WHILE ((LPAREN expression=exp? RPAREN)|expression=exp) statement ;

for: FOR LPAREN declaration? TERM expression=exp? TERM forProgress? RPAREN body=statement ; // TODO declaration | assignment

forProgress: assignment|inc|dec;

declaration: FINAL? (type | VAR) id=ID (ASSIGN (expression=exp | arrayInitializer=arrayLiteral))?;

assignment: id=compId operator=(ASSIGN | PLUS_ASSIGN | MINUS_ASSIGN | MULT_ASSIGN | DIV_ASSIGN | MOD_ASSIGN) expression=exp; // TODO field set (classes)

compId: ID (DOT ID)*;

arrayAssignment: target=exp LBRACK index=exp RBRACK ASSIGN expression=exp;

inc: target=exp INC;

dec: target=exp DEC;

return: RETURN expression=exp?;

call: id=ID LPAREN args=expList? RPAREN;

break: BREAK;

//nop: TERM;

expList: exp (COMMA exp)*;

arrayLiteral: LCURLY (arrayLiteralElement (COMMA arrayLiteralElement)*)? RCURLY;

arrayLiteralElement: exp | arrayLiteral;

exp:
    LPAREN exp RPAREN                         # bracketsExpr
    | newCall                                   # objectAllocExpr
    | target=exp DOT fieldId=ID                 # fieldExpr
    | target=exp LBRACK index=exp RBRACK        # arrayExpr
    | uop target=exp                            # unaryOp
    | NEW typeName=(ID|INT_TYPE|DOUBLE_TYPE|CHAR_TYPE) dimensions              # arrayAllocExpr
    | exp DOT call                              # instanceCallExpr
    | LPAREN castType=(INT_TYPE|DOUBLE_TYPE|CHAR_TYPE) RPAREN target=exp # castExpr
    | left=exp bopMul right=exp                 # binaryOpMul
    | left=exp bopAdd right=exp                 # binaryOpAdd
    | left=exp bopRel right=exp                 # binaryOpRel
    | condition=exp QUESTION trueCase=exp COLON falseCase=exp # conditionalExpr
    | call                                      # callExpr
    | left=exp AND right=exp                    # andExpr
    | left=exp OR right=exp                     # orExpr
    | left=exp XOR right=exp                    # xorExpr
    | ID                                        # idExpr
    | INT                                       # intExpr
    | DOUBLE                                    # doubleExpr
    | BOOLEAN                                   # boolExpr
    | CHAR                                      # charExpr
    | NULL                                      # nullExpr
    | STRING                                    # stringExpr
;

newCall:
    NEW typeName=ID LPAREN args=expList? RPAREN;

instanceCallStatement:
    exp DOT call;

dimensions:
    (LBRACK exp RBRACK)+
;

uop: NOT | MINUS;

bopMul:
MULT | DIV | MOD;

bopAdd:
PLUS | MINUS;

bopRel:
EQ | NEQ
|GT  | GTE | LT | LTE
|GTE_MIS | LTE_MIS | NEQ_MIS;

expCall:
    expLiteral EOF;

expLiteral:
id=ID LPAREN args=expLiteralList? RPAREN                    # callLiteral
| NEW id=ID LPAREN args=expLiteralList? RPAREN              # newCallLiteral
| expLiteral DOT id=ID LPAREN args=expLiteralList? RPAREN   # instanceCallLiteral
| moduleId=ID  DOT id=ID LPAREN args=expLiteralList? RPAREN       # moduleCallLiteral
| LBRACK elements=expLiteralList? RBRACK                    # arrayLiteralBrackets
| MINUS? INT                                                # intLiteral
| MINUS? DOUBLE                                             # doubleLiteral
| BOOLEAN                                                   # boolLiteral
| CHAR                                                      # charLiteral
| NULL                                                      # nullLiteral
| STRING                                                    # stringLiteral
;

expLiteralList: expLiteral (COMMA expLiteral)*;


PLUS: '+' ;
MINUS: '-' ;
MULT: '*' ;
DIV: '/' ;
MOD: '%' ;

LPAREN: '(' ;
RPAREN: ')' ;

LCURLY: '{' ;
RCURLY: '}' ;

LBRACK: '[' ;
RBRACK: ']' ;

ASSIGN: '=' ;

PLUS_ASSIGN: '+=' ;
PLUS_ASSIGN_MIS: {isTokenFlagEnabled()}? '=+' ;

MINUS_ASSIGN: '-=' ;

MULT_ASSIGN: '*=' ;
MULT_ASSIGN_MIS: {isTokenFlagEnabled()}? '=*' ;

DIV_ASSIGN: '/=' ;
DIV_ASSIGN_MIS: {isTokenFlagEnabled()}? '=/' ;

MOD_ASSIGN: '%=' ;
MOD_ASSIGN_MIS: {isTokenFlagEnabled()}? '=%' ;



EQ: '==' ;
NEQ: '!=' ;
NEQ_MIS: {isTokenFlagEnabled()}? '=!' ;

GT: '>' ;
GTE: '>=' ;
GTE_MIS: {isTokenFlagEnabled()}? '=>' ;

LT: '<' ;
LTE: '<=' ;
LTE_MIS: {isTokenFlagEnabled()}? '=<';

NOT: '!' ;
AND: '&&';
OR: '||';
XOR: '^';

COMMA: ',' ;
TERM: ';' ;

QUESTION: '?';

COLON: ':';

DOT: '.';

BOOLEAN: 'true'|'false';

CLASS: 'class';

FINAL: 'final';

STATIC: 'static';

VAR: 'var';

RECORD: 'record';

IF: 'if';

ELSE: 'else';

WHILE: 'while';

FOR: 'for';

RETURN: 'return';

BREAK: 'break';

ASSERT: 'assert';

NEW: 'new';

INC: '++';
DEC: '--';

NULL: 'null';

INT: [0-9]+;

DOUBLE: [0-9]* '.' [0-9]+;

CHAR: '\''.'\'';

INT_TYPE: 'int' ;
DOUBLE_TYPE: 'double' ;
CHAR_TYPE: 'char' ;

ID: [a-zA-Z] [a-zA-Z0-9_]* ;

STRING: '"'~([\n"])*'"';

//NL: ('\n'|'\r\n');

LINE_COMMENT: '//' ~[\r\n]* -> channel(HIDDEN);

WS: [ \t\r\n]+ -> channel(HIDDEN) ;
