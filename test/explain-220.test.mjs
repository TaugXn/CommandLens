import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import cases from "./fixtures/commands-220.json" with { type: "json" };
import { parseRuleMarkdown, explainCommand } from "../app/src/core/explain.mjs";
import { readableExplanation, titleParts } from "../app/ui/assets/explanation.mjs";

const rules = parseRuleMarkdown(readFileSync(new URL("../app/rules/builtin.md",import.meta.url),"utf8"),"built-in");
import views from "./fixtures/views-220.json" with { type: "json" };
const byId = new Map(views.map(([id,...view])=>[id,view]));
assert.equal(byId.size,220);
const expected = {
  E74: [/删除.*old/,/分支/], E129: [/强制.*main/], E130: [/镜像.*origin.*删除/,/当前分支/],
  E131: [/删除.*标签 v1/], E70: [/查看.*user.name/,/设置|更改/], E71: [/查看/,/设置|更改/],
  S6: [/未设.*空.*删除/], S50: [/输出/,/删除/], S9: [/写入 b.*截断 a/], S55: [/追加 b.*截断 a/],
  S10: [/原标准输出/], S11: [/标准输出和错误输出.*a/], S14: [/标准输出.*错误输出/],
  S51: [/标准输出和错误输出.*log/], S52: [/描述符 3/,/标准输出写入/],
  S53: [/删除 a b/,/\$1/], S29: [/脚本.*删除/], S30: [/读取/,/删除/],
  E6: [/环境变量/,/文件夹/], E100: [/注册表/,/文件夹/], E101: [/环境变量/], E106: [/主目录/],
  E5: [/保存/,/进入/], E107: [/ID.*123/], E108: [/跳过 2.*3/], E160: [/跳过 5.*3/],
  E154: [/原名/], E155: [/原名/], E156: [/删除.*上一步/], E157: [/结束.*foo/],
  E119: [/列出/,/运行指定工具/], E120: [/只更新锁文件/,/安装当前/], E121: [/out.*foo|foo.*out/],
  E150: [/前缀.*out|out.*前缀/], E85: [/主目录/], E86: [/上[一次]/], E92: [/除.*末尾.*2/],
  E99: [/删除空目录/], E132: [/排除.*keep/], E26: [/所有者.*增加.*执行/], E27: [/通配符.*src|src.*通配符/],
  E24: [/退出码.*0/,/关闭终端/], E76: [/新建.*分支/,/提交/], E80: [/当前分支名/], E84: [/判断.*祖先/],
};
assert.equal(new Set(cases.map(c=>c[0])).size,220);
for (const [id,shell,command,ids,limit] of cases) test(id+" "+command,()=>{
  const r = readableExplanation(explainCommand(command,shell,rules,limit));
  const title = titleParts(r).join("");
  const text = [title,...r.summaryLines,...r.effects].join(" ");
  assert.ok(title && r.summaryLines.length);
  assert.deepEqual(r.ruleIds,ids);
  const [heading,lines,effects] = byId.get(id);
  assert.equal(title,heading);
  assert.deepEqual(r.summaryLines,lines);
  assert.deepEqual(r.effects,effects);
  if (expected[id]) {
    const [positive,negative] = expected[id];
    assert.match(text,positive);
    if (negative) assert.doesNotMatch(text,negative);
  }
});

// Assert each visible surface independently. Literal command text may contain dangerous words.
function review(id,command,title,body,effects,shell="bash") {
  test(id+" "+shell+" "+command,()=>{
    const result = readableExplanation(explainCommand(command,shell,rules));
    const check = (text,pattern) => {
      if (Array.isArray(pattern)) {
        if (pattern[0]) assert.match(text,pattern[0]);
        assert.doesNotMatch(text,pattern[1]);
      } else if (pattern) assert.match(text,pattern);
    };
    check(titleParts(result).join(""),title);
    check(result.summaryLines.join(" "),body);
    check(result.effects.join(" "),effects);
  });
}
for (const args of ["--add user.name Alice","--replace-all user.name Bob","--remove-section user",
  "--rename-section old new","--edit",'user.name ""']) {
  review("D086","git config --global "+args,/设置|删除|重命名|编辑|添加/,/全局/,/更改/);
}
review("D086","git config --file foo user.name Bob",/设置.*foo/,/foo.*user.name.*Bob/,/foo/);
review("D086","git config --get-urlmatch http.sslVerify https://example.org",/查看/,/http.sslVerify/,[null,/更改/]);
review("D086","git config --unknown a b",[null,/查看/],/未确定/,/可能/);
review("D069","git push -u origin main",/main.*origin/,/main.*origin/,/远端/);
review("D069","git push --force-with-lease=main:abc origin HEAD:main",/HEAD:main.*origin/,/预期/,/强制/);
for (const args of ["--force-with-lease=refs/heads/topic origin +main","--force-with-lease=topic origin main",
  "--force-with-lease=topic origin topic +main","--force-with-lease=topic origin HEAD:main"]) {
  review("D069","git push "+args,[/main/,/符合预期/],[/租约.*topic/,/仅在远端引用符合预期/],
    [args.includes("+main") ? /强制更新 main/ : /main/,/仅在远端引用符合预期/]);
}
review("D069","git push --force-with-lease origin +main",/强制更新 main/,[/main/,/符合预期/],[/强制更新 main/,/符合预期/]);
review("D069","git push --atomic origin :old main",/删除.*old.*main/,/删除.*old.*main/,/删除/);
review("D069","git push --mirror --unknown origin",[null,/默认远端/],[/未确定/,/默认远端/],/删除/);
review("D069","git push --dry-run --mirror origin",/模拟.*镜像.*origin/,/预演.*refs\//,[/联系/,/删除|强制更新/]);
for(const expr of ["-type d -empty -o -delete","-type d ! -empty -delete","-delete -type d -empty","-type d -empty , -delete"])
  review("D123","find . "+expr,[/删除/,/空目录/],[/删除/,/空目录/],[/删除/,/空目录/]);
review("D123","find . -type d -empty -delete",/删除.*空目录/,/尝试删除空目录/,/删除空目录/);
review("D123","find . -name '-delete'",/查找/,[null,/删除/],[null,/删除/]);
for (const word of ["prefix$(rm tmp)","$(rm a)$(rm b)",'"$(rm tmp)"']) {
  review("S-A",'x=yes; echo "${x:-'+word+'}"',[null,/删除/],[null,/删除/],[null,/删除/]);
}
review("S-A",'x=; echo "${x:-prefix$(rm tmp)}"',/删除/,/删除/);
review("S-A",'echo "${x:-prefix$(rm tmp)}"',/仅当/,/未设置或为空/);
review("S-F",'bash -c \'set -- safe; rm "$1"\' _ old',[/删除/,/old/],[/safe|未确定/,/old/],[null,/old/]);
review("S-F",'bash -c \'shift; rm "$1"\' _ old next',[/删除/,/old/],[/next|未确定/,/old/],[null,/old/]);
for(const r of [" >/dev/null"," >&-"," >out"," 1>&2"]) review("S-G","printf '%s' 'rm tmp'"+r+" | bash",[null,/删除/],[null,/删除/],[null,/删除/]);
for(const r of [" 2>err | bash"," | bash -s"," | bash 2<err"]) review("S-G","printf '%s' 'rm tmp'"+r,/删除/,/脚本.*删除/,/删除/);
review("S-C","echo hi >a 2>&1 >b",/写入 b/,[/错误输出写入 a.*标准输出写入 b/,/原标准输出/],/a.*b/);
review("S-E","echo hi 2>err >out",/写入 out/,/错误输出写入 err.*标准输出写入 out/,/err.*out/);
review("D011","Set-Location HKCU:\\Software",/注册表/,[/注册表/,/文件夹/],null,"pwsh");
for(const shell of ["powershell","powershell.exe"]) review("D011","Set-Location",[null,/返回用户主目录/],[null,/当前文件夹/],null,shell);
review("D013","Get-Process -Id 123 | Stop-Process",/结束.*123/,/结束.*123/,/丢失/,"pwsh");
review("D034","Select-Object -First 2 -Last 3 -Skip 4",/4.*2.*3/,/4.*2.*3/,null,"pwsh");
review("D080","git merge-base --is-ancestor a",[null,/undefined/],/不足|缺少/);
review("D108","git ls-tree HEAD",[null,/  /],/HEAD/);
review("D161","fd 'foo.*' src",/src/,/正则.*foo/);

review("S-B","echo hi >/dev/null >out",/写入 out/,[/写入 out/,/丢弃/]);
review("S-G","printf '%s' 'rm tmp' 3>&1 >/dev/null 1>&3 | bash -s -- foo",/删除/,/脚本.*删除/,/删除/);
review("S-G","printf '%s' 'rm tmp' | bash <file",[null,/删除/],[null,/删除/],[null,/删除/]);
review("S-G","printf '%s' 'rm tmp' | bash script.sh",[null,/删除/],[null,/删除/],[null,/删除/]);

for(const expr of ["\\( -type d -empty \\) -o -delete","-delete -o -type d -empty -delete"])
  review("D123","find . "+expr,[/删除/,/空目录/],[/删除/,/空目录/],[/删除/,/空目录/]);

for (const flags of ["--force --force-with-lease","--force-with-lease=main:abc -f"])
  review("D069","git push "+flags+" origin main",/强制更新/, [/强制更新/,/符合预期/], [/强制更新/,/符合预期/]);

for (const args of ["-s -n","-sn","0>&-","0>&2","-s -c 'echo safe'","-- script.sh"])
  review("S-G","printf '%s' 'rm tmp' | bash "+args,[null,/删除/],[null,/删除/],[null,/删除/]);
for (const args of ["-e","--","-s -- -c","-es foo"])
  review("S-G","printf '%s' 'rm tmp' | bash "+args,/删除/,/脚本.*删除/,/删除/);
review("D034","Get-Content x | Select-Object -First 2 -Last 3",/2.*3/,/2.*3/,null,"pwsh");
review("D034","Get-Content x | Select-Object -Skip 1 -First 2 -Last 3",/1.*2.*3/,/1.*2.*3/,null,"pwsh");
review("D013","Get-Process | Stop-Process",/结束.*所有进程/,/结束.*所有进程/,/丢失/,"pwsh");
