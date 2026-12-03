import styles from "./Button.module.css";

// variant: primary | subtle | ghost | danger · size: sm | md | lg
// `as` renders another element (e.g. react-router's Link) with the same look.
export function Button({ variant = "subtle", size = "md", icon: Icon, children, className = "", as: As = "button", ...props }) {
  const extra = As === "button" ? { type: "button" } : {};
  return (
    <As {...extra} className={`${styles.button} ${styles[variant]} ${styles[size]} ${className}`} {...props}>
      {Icon && <Icon size={size === "sm" ? 14 : 16} aria-hidden="true" />}
      {children}
    </As>
  );
}
