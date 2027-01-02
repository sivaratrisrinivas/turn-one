// Deterministic anti-slop checks using the compiler already in the project.
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";

const appFile = name => /\.tsx?$/.test(name);
function files(root) {
  return fs.readdirSync(root,{withFileTypes:true}).flatMap(entry => {
    const name=path.join(root,entry.name);
    return entry.isDirectory()?files(name):appFile(name)?[name]:[];
  });
}

function analyze(name, source) {
  const tree=ts.createSourceFile(name,source,ts.ScriptTarget.Latest,true,name.endsWith("tsx")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const issues=[];
  const metrics={lines:source.trimEnd().split("\n").length,
    codeLines:source.split("\n").filter(line=>line.trim()&&!/^\s*(\/\/|\/\*|\*|\*\/)/.test(line)).length,
    branches:0,assertions:0,explicitAny:0};
  const fail=(pos,rule,advice)=>{
    const {line,character}=tree.getLineAndCharacterOfPosition(pos);
    issues.push(`${name}:${line+1}:${character+1} [${rule}] ${advice}`);
  };
  function visit(node){
    const k=node.kind;
    if(ts.isIfStatement(node)||ts.isConditionalExpression(node)||ts.isCaseClause(node)||ts.isCatchClause(node)||ts.isIterationStatement(node,false)||
      (ts.isBinaryExpression(node)&&[ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)))metrics.branches++;
    if(((ts.isAsExpression(node)||ts.isTypeAssertionExpression(node))&&node.type.getText(tree)!=="const")||ts.isNonNullExpression(node)){
      metrics.assertions++;fail(node.getStart(tree),"unsafe-assertion","Narrow or validate the value; don't override the compiler.");
    }
    if(k===ts.SyntaxKind.AnyKeyword){
      metrics.explicitAny++;fail(node.getStart(tree),"explicit-any","Use a real type or unknown, then narrow it.");
    }
    if(ts.isCatchClause(node)){
      const [only]=node.block.statements;
      if(!only)fail(node.getStart(tree),"empty-catch","Return an explicit fallback or report the failure.");
      if(node.block.statements.length===1&&ts.isThrowStatement(only)&&only.expression?.getText(tree)===node.variableDeclaration?.name.getText(tree))
        fail(node.getStart(tree),"redundant-catch","Delete a try/catch that only rethrows.");
    }
    if(ts.isIfStatement(node)&&node.elseStatement?.getText(tree)===node.thenStatement.getText(tree)){
      fail(node.getStart(tree),"same-branch","Both branches perform the same work; remove the condition.");
    }
    if(ts.isConditionalExpression(node)&&node.whenTrue.getText(tree)===node.whenFalse.getText(tree)){
      fail(node.getStart(tree),"same-branch","Both outcomes are identical; return one value.");
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
  const scanner=ts.createScanner(ts.ScriptTarget.Latest,false,ts.LanguageVariant.Standard,source);
  for(let token=scanner.scan();token!==ts.SyntaxKind.EndOfFileToken;token=scanner.scan()){
    if([ts.SyntaxKind.SingleLineCommentTrivia,ts.SyntaxKind.MultiLineCommentTrivia].includes(token)&&/@ts-(ignore|nocheck|expect-error)\b/.test(scanner.getTokenText()))
      fail(scanner.getTokenPos(),"type-suppression","Fix the type error instead of suppressing it.");
  }
  return {metrics,issues};
}

function summarize(entries){
  const total={lines:0,codeLines:0,branches:0,assertions:0,explicitAny:0},report={},issues=[];
  for(const [name,source] of entries){
    const result=analyze(name,source);report[name]=result.metrics;issues.push(...result.issues);
    for(const key of Object.keys(total))total[key]+=result.metrics[key];
  }
  return {total,report,issues};
}

const current=summarize(files("src").map(name=>[name,fs.readFileSync(name,"utf8")]));
if(process.argv.includes("--metrics")){
  console.log(JSON.stringify({total:current.total,files:current.report},null,2));
}else if(process.argv.includes("--compare")){
  const revision=process.argv[process.argv.indexOf("--compare")+1];
  const names=execFileSync("git",["ls-tree","-r","--name-only",revision,"src"],{encoding:"utf8"}).trim().split("\n").filter(appFile);
  const old=summarize(names.map(name=>[name,execFileSync("git",["show",`${revision}:${name}`],{encoding:"utf8"})]));
  console.log(JSON.stringify({before:old.total,after:current.total},null,2));
}else{
  const fixture=analyze("fixture.ts",`// @ts-ignore\nconst x = value as any;\nconst y = x!;\ntry { run() } catch {}\ntry { run() } catch(e){throw e}\nconst z = x ? 1 : 1;`);
  for(const rule of ["unsafe-assertion","explicit-any","type-suppression","empty-catch","redundant-catch","same-branch"]){
    if(!fixture.issues.some(issue=>issue.includes(`[${rule}]`)))throw new Error(`Lint self-test did not catch ${rule}`);
  }
  const budget=JSON.parse(fs.readFileSync(new URL("../docs/quality-budget.json",import.meta.url),"utf8"));
  const issues=[...current.issues];
  for(const key of ["codeLines","branches"]){
    if(current.total[key]>budget[key])issues.push(`[simplicity-budget] ${key}: ${current.total[key]} exceeds ${budget[key]}. Remove complexity, or justify changing the budget in review.`);
  }
  if(issues.length){console.error(issues.join("\n"));process.exitCode=1;}
  else console.log(`Quality gate passed: ${current.total.codeLines} code lines, ${current.total.branches} branch sites, zero unsafe assertions / explicit any.`);
}
