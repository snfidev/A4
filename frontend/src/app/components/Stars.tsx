import Image from "next/image";
import styles from "./Stars.module.css";
type Props = { value: number; darkMode: boolean; inline?: boolean };
export default function Stars({ value, darkMode, inline = false }: Props) {
 const src = darkMode ? "/sprites/lava-star.png" : "/sprites/tropical-star.png";
 return <div className={`${styles.stars} ${inline ? styles.inline : ""}`} role="img" aria-label={`${value} / 3 csillag`}>
  {[1,2,3].map(star => <Image key={star} src={src} alt="" aria-hidden="true" width={40} height={40} className={star <= value ? styles.filled : styles.empty} />)}
 </div>;
}
