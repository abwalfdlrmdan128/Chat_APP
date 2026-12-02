using Chat.Application.DTOs;
using FluentValidation;

namespace Chat.Application.Validators;

public class RegisterRequestValidator : AbstractValidator<RegisterRequest>
{
    public RegisterRequestValidator()
    {
        RuleFor(x => x.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.UserName).NotEmpty().Length(3, 30).Matches("^[a-zA-Z0-9_.]+$").WithMessage("User name may contain letters, digits, '_' and '.' only.");
        RuleFor(x => x.FullName).NotEmpty().MaximumLength(100);
        RuleFor(x => x.DisplayName).MaximumLength(50);
        RuleFor(x => x.Password).NotEmpty().MinimumLength(8).MaximumLength(100);
    }
}

public class LoginRequestValidator : AbstractValidator<LoginRequest>
{
    public LoginRequestValidator()
    {
        RuleFor(x => x.EmailOrUserName).NotEmpty().MaximumLength(256);
        RuleFor(x => x.Password).NotEmpty().MaximumLength(100);
    }
}

public class ChangePasswordRequestValidator : AbstractValidator<ChangePasswordRequest>
{
    public ChangePasswordRequestValidator()
    {
        RuleFor(x => x.CurrentPassword).NotEmpty();
        RuleFor(x => x.NewPassword).NotEmpty().MinimumLength(8).MaximumLength(100);
    }
}

public class UpdateProfileRequestValidator : AbstractValidator<UpdateProfileRequest>
{
    public UpdateProfileRequestValidator()
    {
        RuleFor(x => x.FullName).NotEmpty().MaximumLength(100);
        RuleFor(x => x.DisplayName).NotEmpty().MaximumLength(50);
        RuleFor(x => x.Bio).MaximumLength(500);
    }
}

public class CreateGroupRequestValidator : AbstractValidator<CreateGroupRequest>
{
    public CreateGroupRequestValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
        RuleFor(x => x.MemberIds).NotNull().NotEmpty().Must(l => l.Count <= 255).WithMessage("A group can have at most 256 members.");
    }
}

public class AddMembersRequestValidator : AbstractValidator<AddMembersRequest>
{
    public AddMembersRequestValidator()
    {
        RuleFor(x => x.UserIds).NotNull().NotEmpty().Must(l => l.Count <= 255);
    }
}

public class UpdateGroupRequestValidator : AbstractValidator<UpdateGroupRequest>
{
    public UpdateGroupRequestValidator() => RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
}

public class UpdateMemberRoleRequestValidator : AbstractValidator<UpdateMemberRoleRequest>
{
    public UpdateMemberRoleRequestValidator() => RuleFor(x => x.Role).IsInEnum();
}

public class SendMessageRequestValidator : AbstractValidator<SendMessageRequest>
{
    public SendMessageRequestValidator()
    {
        RuleFor(x => x.Content).MaximumLength(4000);
        RuleFor(x => x.ClientMessageId).MaximumLength(64);
        RuleFor(x => x.AttachmentIds).Must(l => l == null || l.Count <= 10).WithMessage("At most 10 attachments per message.");
        RuleFor(x => x).Must(x => !string.IsNullOrWhiteSpace(x.Content) || (x.AttachmentIds?.Count ?? 0) > 0)
            .WithName("Content").WithMessage("A message needs text or at least one attachment.");
    }
}

public class EditMessageRequestValidator : AbstractValidator<EditMessageRequest>
{
    public EditMessageRequestValidator() => RuleFor(x => x.Content).NotEmpty().MaximumLength(4000);
}

public class ReactRequestValidator : AbstractValidator<ReactRequest>
{
    public ReactRequestValidator() => RuleFor(x => x.Emoji).NotEmpty().MaximumLength(16);
}
