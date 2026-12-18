import { SunatTabs } from "./tabs";

export default function SunatLayout({ children }: LayoutProps<"/sunat">) {
  return (
    <>
      <SunatTabs />
      {children}
    </>
  );
}
