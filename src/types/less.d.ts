declare module 'less' {
  interface LessRenderOptions {
    paths?: string[];
  }
  interface LessRenderOutput {
    css: string;
  }
  const less: {
    render(input: string, options?: LessRenderOptions): Promise<LessRenderOutput>;
  };
  export default less;
}
