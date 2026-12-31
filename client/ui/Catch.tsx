/** If a screen breaks, say so and offer a way on, instead of leaving an empty page. */
import { Component, type ReactNode } from "react";
export class Catch extends Component<{ children: ReactNode }> {
  state = { broke: false }; static getDerivedStateFromError() { return { broke: true }; } componentDidCatch(e: unknown) { console.error(e); }
  render() { return this.state.broke ? <Fatal title="Something broke on this screen" text="Reload the page to go on. Your progress is saved on the server, and a match keeps your seat for 25 seconds." /> : this.props.children; }
}
export const Fatal = ({ title, text }: { title: string; text: string }) => <div className="fatal" role="alert"><h1>{title}</h1><p>{text}</p><button className="go" autoFocus onClick={() => location.reload()}>Reload</button></div>;
