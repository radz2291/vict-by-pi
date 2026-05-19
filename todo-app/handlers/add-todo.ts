export async function handler(input: any, ctx: any) {
  const todo = { id: `todo-${Date.now()}`, text: input.text, done: false };
  ctx.dataLayer.write('todos', todo);
  return todo;
}
