// Space checks. Later Phase 4a tasks append blocks below, each marked `// P4.n topic`.
const check = (label: string, actual: unknown, wanted: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
    process.exit(1);
  }
};

// P4.0 harness self-test
check("check passes on equal values", { a: [1, 2] }, { a: [1, 2] });
check("check compares by serialization", [{ id: "a" }], [{ id: "a" }]);

console.log("space ok");
