import {ParserRuleContext} from "antlr4";
import {TraceEntry} from "./Interpreter";

export function last<T>(arr: T[]): T {
    return arr[arr.length - 1];
}

export function lastTrace(trace: TraceEntry): TraceEntry {
    if(trace.children)
        return lastTrace(last(trace.children))
    else
        return trace
}

export function countTraceEntries(trace: TraceEntry): number {
    if(trace.children)
        return 1 + trace.children.length + trace.children.map(e => countTraceEntries(e)).reduce((a,c) => a + c, 0)
    else
        return 1
}


export function flatTrace(trace: TraceEntry): TraceEntry[]{
    if(trace.children)
        return [trace, ... trace.children.flatMap(t => flatTrace(t))]
    else
        return [trace]
}

export function filter<T>(ctx: ParserRuleContext, pred: (o: unknown) => boolean): T[] {
    const result: T[] = [];
    for (let i = 0; i < ctx.getChildCount(); i++) {
        const child = ctx.getChild(i);
        if (pred(child)) {
            result.push(child as T);
        }
    }
    return result
}

export function levenshteinDistance(a: string, b: string): number {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;

    // Keep the shorter string as columns to minimize memory
    if (a.length > b.length) [a, b] = [b, a];

    const prev = Array.from({ length: a.length + 1 }, (_, i) => i);

    for (let j = 1; j <= b.length; j++) {
        let diag = prev[0];
        prev[0] = j;

        for (let i = 1; i <= a.length; i++) {
            const temp = prev[i];
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            prev[i] = Math.min(
                prev[i] + 1,      // deletion
                prev[i - 1] + 1,  // insertion
                diag + cost       // substitution
            );
            diag = temp;
        }
    }

    return prev[a.length];
}

export function levenshteinSimilarity(a: string, b: string): number {
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 1;
    return 1 - levenshteinDistance(a, b) / maxLen;
}

export function similarIds(a: string, b: string): boolean {
    return levenshteinSimilarity(a, b) >= .5;
}