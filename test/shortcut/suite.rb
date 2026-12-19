require 'xcodeproj'
project = Xcodeproj::Project.new('Checks.xcodeproj')
target=project.new_target(:ui_test_bundle,'Checks',:ios,'17.0')
target.add_file_references([project.main_group.new_file('Checks.swift')])
target.build_configurations.each do |config|
  config.build_settings['PRODUCT_BUNDLE_IDENTIFIER']='com.hanasand.uitests.chatcheck'
  config.build_settings['GENERATE_INFOPLIST_FILE']='YES'
  config.build_settings['SWIFT_VERSION']='5.0'
  config.build_settings['TARGETED_DEVICE_FAMILY']='1'
end
project.save
scheme=Xcodeproj::XCScheme.new
scheme.add_build_target(target)
scheme.add_test_target(target)
scheme.save_as(project.path, 'Checks')
