import { SignUp } from "@clerk/nextjs";

export default function SignUpPage() {
    return (
        <div className="flex min-h-screen items-center justify-center bg-neutral-950">
            <SignUp
                appearance={{
                    elements: {
                        rootBox: "mx-auto",
                        card: "bg-neutral-900 border border-neutral-800",
                        headerTitle: "text-neutral-100",
                        headerSubtitle: "text-neutral-400",
                        socialButtonsBlockButton: "bg-neutral-800 border-neutral-700 text-neutral-100 hover:bg-neutral-700",
                        formButtonPrimary: "bg-blue-600 hover:bg-blue-500 text-white",
                        footerActionText: "text-neutral-400",
                        footerActionLink: "text-blue-500 hover:text-blue-400",
                        identityPreviewText: "text-neutral-100",
                        identityPreviewEditButton: "text-blue-500 hover:text-blue-400",
                        formFieldLabel: "text-neutral-300",
                        formFieldInput: "bg-neutral-800 border-neutral-700 text-neutral-100 focus:ring-blue-500 focus:border-blue-500",
                        dividerText: "text-neutral-500",
                        dividerLine: "bg-neutral-800"
                    },
                }}
            />
        </div>
    );
}
