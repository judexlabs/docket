declare module '*.css?url' {
  const src: string;

  export default src;
}

declare module '*.wasm' {
  const mod: WebAssembly.Module;

  export default mod;
}
