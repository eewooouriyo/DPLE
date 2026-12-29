const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const interpreter = path.join(root, "DTECH_interpreter.js");

function runDtech(source, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dple-conformance-"));
  const ext = options.extension || ".dple";
  const file = path.join(dir, "case" + ext);
  fs.writeFileSync(file, source, "utf8");
  try {
    const result = spawnSync(process.execPath, [interpreter, file], {
      cwd: dir,
      encoding: "utf8",
      input: options.input || "",
      timeout: options.timeout || 5000,
      maxBuffer: 1024 * 1024,
      env: options.env || process.env
    });
    const files = {};
    for (const name of fs.readdirSync(dir)) {
      const target = path.join(dir, name);
      if (fs.statSync(target).isFile()) files[name] = fs.readFileSync(target, "utf8");
    }
    return {
      stdout: result.stdout || "",
      stderr: result.stderr || "",
      status: result.status,
      signal: result.signal,
      error: result.error,
      files,
      dir
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function program(body, debug = true) {
  return [
    "<type:dtech:code>",
    "@command.console.debug.==true",
    body
  ].join("\n");
}

function outputOf(source, options) {
  const result = runDtech(source, options);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return result.stdout + result.stderr;
}

test("documentation: .dple extension and required header", () => {
  const result = runDtech("<type:dtech:code>\nprint(\"OK\")");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /OK/);
  const missingHeader = runDtech("print(\"NO HEADER\")");
  assert.notEqual(missingHeader.status, 0);
});

test("documentation: .dtech and .dteche remain accepted", () => {
  for (const extension of [".dtech", ".dteche"]) {
    const out = outputOf("<type:dtech:code>\nprint(\"EXTENSION_OK\")", { extension });
    assert.match(out, /EXTENSION_OK/);
  }
});

test("documentation: typed int, float, string and bool variables", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#i",
    "@command.get.create.variable.float.#f",
    "@command.get.create.variable.string.#s",
    "@command.get.create.variable.bool.#b",
    "set.#i.to.42",
    "set.#f.to.2.5",
    'set.#s.to."hello"',
    "set.#b.to.true",
    'print("VALUES " #i)',
  ].join("\n")));
  assert.match(out, /VALUES 42/);
  assert.match(out, /"#i": "42n"/);
  assert.match(out, /"#f": 2.5/);
  assert.match(out, /"#s": "hello"/);
  assert.match(out, /"#b": true/);
});

test("documentation: arithmetic precedence, parentheses and signed 64-bit int", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#n",
    "set.#n.to.-(7+3)*4",
    'print("RESULT " #n)',
    "@command.get.create.variable.int.#big",
    "set.#big.to.8009038777205873205",
    'print("BIG " #big)'
  ].join("\n")));
  assert.match(out, /RESULT -40/);
  assert.match(out, /BIG 8009038777205873205/);
});

test("documentation: dynamic variable can change type/value", () => {
  const out = outputOf(program([
    "@command.get.create.dynamic.#value",
    'set.#value.to."first"',
    'print("D1 " #value)',
    "set.#value.to.17",
    'print("D2 " #value)'
  ].join("\n")));
  assert.match(out, /D1 first/);
  assert.match(out, /D2 17/);
});

test("documentation: if / else and comparison operators", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#x",
    "set.#x.to.5",
    "if.#x>3",
    'print("IF_TRUE")',
    "}",
    'else.print("ELSE_BRANCH")',
    "if.#x<3",
    'print("BAD_BRANCH")',
    "}",
  ].join("\n")));
  assert.match(out, /IF_TRUE/);
  assert.doesNotMatch(out, /BAD_BRANCH/);
  assert.doesNotMatch(out, /ELSE_BRANCH/);
});

test("documentation: while(condition) block", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#n",
    "set.#n.to.0",
    "while(\"#n<3\")",
    'print("STEP " #n)',
    "set.#n.to.#n+1",
    "}",
    'print("DONE " #n)'
  ].join("\n")));
  assert.match(out, /STEP 0/);
  assert.match(out, /STEP 1/);
  assert.match(out, /STEP 2/);
  assert.match(out, /DONE 3/);
});

test("documentation: repeat(number) executes its body the requested number of times", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#n",
    "set.#n.to.0",
    "repeat.(3)",
    "set.#n.to.#n+1",
    "}",
    'print("REPEATED " #n)'
  ].join("\n")));
  assert.match(out, /REPEATED 3/);
});

test("documentation: for(start, condition, change) loop", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#i",
    "set.#i.to.0",
    "for.(set.#i.to.0,#i<3,set.#i.to.#i+1)",
    'print("FOR " #i)',
    "}",
    'print("FOR_DONE")'
  ].join("\n")));
  assert.match(out, /FOR 0/);
  assert.match(out, /FOR 1/);
  assert.match(out, /FOR 2/);
  assert.match(out, /FOR_DONE/);
});

test("documentation: array create/add/print/rename/delete", () => {
  const out = outputOf(program([
    "@command.get.create.array.int.#items",
    "array.add.#items.10",
    "array.add.#items.20",
    "array.get.#items.print",
    "array.rename.#items.#renamed",
    "array.get.#renamed.print",
    "array.delete.(#renamed)",
    "array.get.#renamed.print"
  ].join("\n")));
  assert.match(out, /10/);
  assert.match(out, /20/);
  assert.match(out, /\[\]/);
});

test("documentation: array.remove removes the selected object, not the array", () => {
  const out = outputOf(program([
    "@command.get.create.array.object.#objects",
    "@command.get.create.object.square.#obj",
    "array.add.#objects.#obj",
    "array.remove.(#obj)",
    "array.get.#objects.print"
  ].join("\n")));
  assert.match(out, /\[\]/);
});

test("documentation: file write then read", () => {
  const result = runDtech(program([
    'file.(.).write."sample.txt".("content")',
    "file.(sample.txt).read",
    'print("FILE " #file)'
  ].join("\n")));
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout + result.stderr, /FILE content/);
});

test("documentation: functions and return value", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#x",
    "@command.get.create.variable.int.#y",
    "function.double",
    "set.#y.to.#x*2",
    "}",
    "set.#x.to.9",
    "double()",
    'print("FUNCTION_RESULT " #y)'
  ].join("\n")));
  assert.match(out, /FUNCTION_RESULT 18/);
});

test("documentation: let/use variable transfer", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#source",
    "@command.get.create.variable.int.#target",
    "set.#source.to.23",
    "@command.let.#target.#source",
    'print("TARGET " #target)'
  ].join("\n")));
  assert.match(out, /TARGET 23/);
});

test("documentation: console.info message toggle", () => {
  const out = outputOf([
    "<type:dtech:code>",
    "@command.console.info.==true",
    '@command.console.info("CONSOLE_MESSAGE")'
  ].join("\n"));
  assert.match(out, /CONSOLE_MESSAGE/);
});

test("documentation: affiliate symbol and percentage output", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#money",
    "set.#money.to.77",
    "@command.affiliate.$.to.#money",
    'print("MONEY $" )',
    "25%"
  ].join("\n")));
  assert.match(out, /MONEY 77/);
  assert.match(out, /25%/);
});

test("documentation: send/when event delivery", () => {
  const out = outputOf([
    "<type:dtech:code>",
    "@command.get.create.variable.int.#health",
    "set.#health.to.10",
    'when.received("heal").set.#health.to.#health+5',
    'send("heal")',
    'print("HEALTH " #health)'
  ].join("\n"));
  assert.match(out, /HEALTH 15/);
});

test("documentation: import is explicitly empty until libraries exist", () => {
  const out = outputOf(program('import.anything\nprint("IMPORT_PARSE_OK")'));
  assert.match(out, /IMPORT_PARSE_OK/);
});

test("documentation: drawing primitives", () => {
  const out = outputOf(program([
    "draw.4.square",
    "draw.3.triangle",
    "draw.2.circle"
  ].join("\n")));
  assert.match(out, /┌──────┐/);
  assert.match(out, /△/);
  assert.match(out, /◯/);
});

test("documentation: print.line with zero delay", () => {
  const out = outputOf(program('print.line.0.("LINE_OUTPUT")'));
  assert.match(out, /LINE_OUTPUT/);
});

test("documentation: wait and end", () => {
  const out = outputOf(program([
    "wait.(0)",
    'print("BEFORE_END")',
    "end",
    'print("AFTER_END")'
  ].join("\n")));
  assert.match(out, /BEFORE_END/);
  assert.doesNotMatch(out, /AFTER_END/);
});

test("documentation: mouse input reports unavailable graphical backend without crashing", () => {
  const out = outputOf(program("@command.console.warning.==true\n@@input.mouse"));
  assert.match(out, /graphical environment/i);
});

test("documentation: comments are ignored", () => {
  const out = outputOf(program([
    "// this is a comment",
    'print("COMMENT_OK")'
  ].join("\n")));
  assert.match(out, /COMMENT_OK/);
});


test("documentation: keyboard input is assigned to @@input", () => {
  const out = outputOf(program([
    "@@input",
    'print("INPUT " @@input)'
  ].join("\n")), { input: "typed-value\n" });
  assert.match(out, /INPUT typed-value/);
});

test("documentation: elseif evaluates the next condition", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#x",
    "set.#x.to.2",
    "if.#x==1",
    'print("FIRST")',
    "}",
    "elseif.#x==2",
    'print("SECOND")',
    "}",
    'else.print("OTHER")'
  ].join("\n")));
  assert.match(out, /SECOND/);
  assert.doesNotMatch(out, /FIRST|OTHER/);
});

test("documentation: forever repeats until end stops the program", () => {
  const out = outputOf(program([
    "forever",
    'print("FOREVER_TICK")',
    "end",
    "}",
    'print("AFTER_FOREVER")'
  ].join("\n")));
  assert.match(out, /FOREVER_TICK/);
  assert.doesNotMatch(out, /AFTER_FOREVER/);
});

test("documentation: end.wait stops execution after waiting", () => {
  const out = outputOf(program([
    'print("BEFORE_WAIT_END")',
    "end.wait.(0)",
    'print("AFTER_WAIT_END")'
  ].join("\n")));
  assert.match(out, /BEFORE_WAIT_END/);
  assert.doesNotMatch(out, /AFTER_WAIT_END/);
});

test("documentation: instruction executes its embedded command", () => {
  const out = outputOf(program('instruccion.5.print("INSTRUCTION_OK")'));
  assert.match(out, /INSTRUCTION_OK/);
});

test("documentation: console log writes enabled messages without crashing", () => {
  const out = outputOf([
    "<type:dtech:code>",
    "@command.console.info.==true",
    '@command.console.log.file=="conformance".log',
    '@command.console.info("LOG_MESSAGE")'
  ].join("\n"));
  assert.match(out, /LOG_MESSAGE/);
});

test("documentation: return exits the function and returns control to its caller", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#x",
    "set.#x.to.4",
    "function.double",
    "return.(#x*2)",
    "}",
    "double()",
    'print("CALLER_CONTINUES")'
  ].join("\n")));
  assert.match(out, /CALLER_CONTINUES/);
});


test("array.delete removes the array itself and reports a second deletion", () => {
  const out = outputOf(program([
    "@command.console.warning.==true",
    "@command.get.create.array.int.#items",
    "array.add.#items.7",
    "array.delete.(#items)",
    "array.delete.(#items)"
  ].join("\n")));
  assert.match(out, /Array #items does not exist/);
});

test("array.remove removes only the selected object and preserves other objects", () => {
  const out = outputOf(program([
    "@command.console.warning.==true",
    "@command.get.create.array.object.#objects",
    "@command.get.create.object.square.#first",
    "@command.get.create.object.circle.#second",
    "array.add.#objects.#first",
    "array.add.#objects.#second",
    "array.remove.(#first)",
    "array.get.#objects.print"
  ].join("\n")));
  assert.ok(out.includes("[ { type: 'circle' } ]"));
});

test("array types reject values with incompatible types", () => {
  const out = outputOf(program([
    "@command.console.error.==true",
    "@command.get.create.array.int.#numbers",
    "array.add.#numbers.5",
    'array.add.#numbers."not-a-number"',
    "array.get.#numbers.print"
  ].join("\n")));
  assert.match(out, /does not match array type int/);
  assert.match(out, /5n/);
  assert.doesNotMatch(out, /not-a-number/);
});

test("return exposes the returned expression as #return", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#x",
    "set.#x.to.4",
    "function.double",
    "return.(#x*2)",
    "}",
    "double()",
    'print("RETURN_VALUE " #return)'
  ].join("\n")));
  assert.match(out, /RETURN_VALUE 8/);
});

test("end.repeat reruns the complete program the requested total number of times", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#counter",
    "set.#counter.to.#counter+1",
    'print("PASS " #counter)',
    "end.repeat.(3)"
  ].join("\n")));
  assert.match(out, /PASS 1/);
  assert.match(out, /PASS 2/);
  assert.match(out, /PASS 3/);
  assert.doesNotMatch(out, /PASS 4/);
});

test("instruction commands execute by descending priority within a consecutive batch", () => {
  const out = outputOf(program([
    'instruccion.1.print("LOW")',
    'instruccion.10.print("HIGH")',
    'instruccion.5.print("MID")'
  ].join("\n")));
  assert.ok(out.indexOf("HIGH") < out.indexOf("MID"));
  assert.ok(out.indexOf("MID") < out.indexOf("LOW"));
});

test("instruction rejects priorities outside the documented range", () => {
  const out = outputOf(program('instruccion.11.print("INVALID")'));
  assert.match(out, /priority must be an integer from 0 to 10/);
  assert.doesNotMatch(out, /INVALID/);
});

test("console all writes timestamped log output", () => {
  const result = runDtech([
    "<type:dtech:code>",
    "@command.console.all.==true",
    '@command.console.log.file=="all-test".log',
    '@command.console.info("INFO_CHANNEL")'
  ].join("\n"));
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.files["all-test.log"] || "", /INFO_CHANNEL/);
  assert.match(result.files["all-test.log"] || "", /\d{4}-\d{2}-\d{2}T/);
});

test("console channels remain disabled when explicitly false", () => {
  const out = outputOf([
    "<type:dtech:code>",
    "@command.console.info.==false",
    '@command.console.info("HIDDEN_INFO")',
    'print("VISIBLE_PROGRAM")'
  ].join("\n"));
  assert.doesNotMatch(out, /HIDDEN_INFO/);
  assert.match(out, /VISIBLE_PROGRAM/);
});

test("arrays support float, bool and string values", () => {
  const out = outputOf(program([
    "@command.get.create.array.float.#floats",
    "@command.get.create.array.bool.#flags",
    "@command.get.create.array.string.#names",
    "array.add.#floats.1.5",
    "array.add.#flags.true",
    'array.add.#names."DPLE"',
    "array.get.#floats.print",
    "array.get.#flags.print",
    "array.get.#names.print"
  ].join("\n")));
  assert.match(out, /1.5/);
  assert.match(out, /true/);
  assert.match(out, /DPLE/);
});

test("comma line continuation joins command fragments", () => {
  const out = outputOf(program([
    "@command.get.create.variable.int.#number",
    "set.#number.to.1,",
    "+ 2",
    'print("CONTINUED " #number)'
  ].join("\n")));
  assert.match(out, /CONTINUED 3/);
});

test("server binds to the explicitly configured loopback IP", async () => {
  const net = require("node:net");
  const http = require("node:http");
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dple-server-"));
  const file = path.join(dir, "server.dple");
  fs.writeFileSync(file, [
    "<type:dtech:code>",
    "@command.console.info.==true",
    `@command.start.server.port."${port}".max.joins=="1".IP:"127.0.0.1"`
  ].join("\n"));
  const child = require("node:child_process").spawn(process.execPath, [interpreter, file], {
    cwd: dir, stdio: ["pipe", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk.toString(); });
  child.stderr.on("data", chunk => { output += chunk.toString(); });
  try {
    await new Promise((resolve, reject) => {
      const started = Date.now();
      const poll = () => {
        if (/Listening on port/.test(output)) return resolve();
        if (child.exitCode !== null) return reject(new Error(output));
        if (Date.now() - started > 4000) return reject(new Error("Server did not start: " + output));
        setTimeout(poll, 25);
      };
      poll();
    });
    const responsePromise = new Promise((resolve, reject) => {
      const req = http.get({host:"127.0.0.1",port,path:"/health"}, res => {
        let body = "";
        res.on("data", chunk => body += chunk.toString());
        res.on("end", () => resolve({status:res.statusCode,body}));
      });
      req.on("error", reject);
      setTimeout(() => req.destroy(new Error("HTTP request timed out")), 4000);
    });
    await new Promise((resolve, reject) => {
      const started = Date.now();
      const poll = () => {
        if (/Incoming request #1/.test(output)) return resolve();
        if (Date.now() - started > 2500) return reject(new Error("Request did not reach server: " + output));
        setTimeout(poll, 20);
      };
      poll();
    });
    const overflow = await new Promise((resolve, reject) => {
      const req = http.get({host:"127.0.0.1",port,path:"/overflow"}, res => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      });
      req.on("error", reject);
      setTimeout(() => req.destroy(new Error("Overflow request timed out")), 2000);
    });
    assert.equal(overflow, 503, "server must reject requests above max.joins");
    child.stdin.write("reject 1\n");
    const response = await responsePromise;
    assert.equal(response.status, 403);
    assert.equal(response.body, "Forbidden");

    const os = require("node:os");
    const externalIp = Object.values(os.networkInterfaces()).flat().find(item => item && item.family === "IPv4" && !item.internal)?.address;
    if (externalIp) {
      const externallyReachable = await new Promise(resolve => {
        const socket = net.connect({host:externalIp,port}, () => { socket.destroy(); resolve(true); });
        socket.on("error", () => resolve(false));
        socket.setTimeout(500, () => { socket.destroy(); resolve(false); });
      });
      assert.equal(externallyReachable, false, "server must bind only to configured loopback IP");
    }

    child.stdin.write("shutdown\n");
    await new Promise(resolve => child.once("exit", resolve));
  } finally {
    if (child.exitCode === null) child.kill();
    fs.rmSync(dir, {recursive:true,force:true});
  }
});


test("network.connect dispatches to the bundled Python network client", t => {
  if (process.platform === "win32") {
    t.skip("The lightweight fake-Python launcher is POSIX-specific.");
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dple-network-stub-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const python = path.join(bin, "python");
  fs.writeFileSync(python, ["#!/bin/sh", "printf 'NETWORK_CLIENT_LAUNCHED'", "exit 0", ""].join("\n"), {mode:0o755});
  fs.chmodSync(python, 0o755);
  try {
    const out = outputOf(program("network.connect"), {env:{...process.env,PATH:bin+path.delimiter+process.env.PATH}});
    assert.match(out, /NETWORK_CLIENT_LAUNCHED/);
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
