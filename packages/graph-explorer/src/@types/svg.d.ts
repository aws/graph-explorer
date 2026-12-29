declare module "@iconfu/svg-inject";

declare module "*.svg" {
  const content: string;
  export default content;
}
